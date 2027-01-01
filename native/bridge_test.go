package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"testing"
	"testing/iotest"
	"time"
)

func TestExtensionAccess(t *testing.T) {
	// Chrome's extension ID is derived from the public key in the manifest.
	raw, err := os.ReadFile("../extension/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct{ Key string }
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	key, err := base64.StdEncoding.DecodeString(manifest.Key)
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256(key)
	var id strings.Builder
	for _, b := range hash[:16] {
		id.WriteByte('a' + b>>4)
		id.WriteByte('a' + b&15)
	}
	origin := "chrome-extension://" + id.String() + "/"
	for _, args := range [][]string{{origin}, {origin, "--parent-window=0"}, {origin, "--parent-window=928374"}} {
		if !authorized(args) {
			t.Errorf("rejected %q", args)
		}
	}
	for _, args := range [][]string{nil, {""}, {"https://example.com/"}, {origin + "extra"}, {origin, "--parent-window=+1"}, {origin, "--parent-window=-5"}, {origin, "--parent-window="}, {origin, "--foo"}, {origin, "--parent-window=123", "x"}} {
		if authorized(args) {
			t.Errorf("trusted %q", args)
		}
	}
}

func TestSessionToken(t *testing.T) {
	token := strings.Repeat("0123456789abcdef", 4)
	if got, err := sessionID(strings.NewReader(token)); err != nil || got != token {
		t.Fatal("valid session token rejected")
	}
	for _, input := range []string{token[:63], token + "0", strings.ToUpper(token), token[:63] + "/", token[:63] + "g", ""} {
		if _, err := sessionID(strings.NewReader(input)); err == nil {
			t.Fatal("accepted an invalid session token")
		}
	}
}

func frame(body string) []byte {
	return append(binary.LittleEndian.AppendUint32(nil, uint32(len(body))), body...)
}

func TestFraming(t *testing.T) {
	full := frame("{" + strings.Repeat(" ", maxMessage-2) + "}")
	got, err := readFrame(iotest.OneByteReader(bytes.NewReader(full)))
	if err != nil || !bytes.Equal(got, full) {
		t.Fatal("did not preserve maximum-length frame")
	}
	// No invalid first frame should launch the app.
	for _, input := range [][]byte{
		nil, {5}, {0xff, 0xff, 0xff, 0xff}, {0, 0, 1, 1}, frame(""), frame("false"), frame("[]"),
		frame("   "), frame("{}{}"), frame("{"), frame("{}")[:5], frame("{\"a\":\"\xff\"}"),
	} {
		if err := relay(bytes.NewReader(input), io.Discard, func() (io.ReadWriteCloser, error) {
			t.Fatal("opened connection for malformed input")
			return nil, nil
		}); err == nil {
			t.Fatal("expected error")
		}
	}
}

func TestFullDuplex(t *testing.T) {
	input, browser := io.Pipe()
	out, output := io.Pipe()
	client, server := net.Pipe()
	defer server.Close()
	defer browser.Close()
	defer out.Close()
	if err := server.SetDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		done <- relay(input, output, func() (io.ReadWriteCloser, error) { return client, nil })
	}()
	for _, msg := range []string{`{"type":"offer","filename":"snow ❄.zip"}`, `{"type":"commit"}`} {
		if err := writeFrame(browser, frame(msg)); err != nil {
			t.Fatal(err)
		}
		if got, err := readFrame(server); err != nil || !bytes.Equal(got, frame(msg)) {
			t.Fatal("bad browser to desktop message", err)
		}
		reply := frame(`{"type":"reply"}`)
		if err := writeFrame(server, reply); err != nil {
			t.Fatal(err)
		}
		if got, err := readFrame(out); err != nil || !bytes.Equal(got, reply) {
			t.Fatal("bad desktop to browser reply", err)
		}
	}
	if err := writeFrame(server, frame("bad")); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if !errors.Is(err, errFrame) {
			t.Fatal("bad frame accepted", err)
		}
	case <-time.After(time.Second):
		t.Fatal("host failed to close on malformed response")
	}
}

func TestLaunchAndRetry(t *testing.T) {
	for _, tc := range []struct {
		fails, launches int
		limit           time.Duration
		wantError       bool
	}{
		{0, 0, 0, false}, {1, 1, time.Second, false}, {2, 1, 0, true},
	} {
		calls, starts := 0, 0
		client, server := net.Pipe()
		dial := func() (io.ReadWriteCloser, error) {
			calls++
			if calls <= tc.fails {
				return nil, errors.New("not ready")
			}
			return client, nil
		}
		launch := func() error { starts++; return nil }
		got, err := connectOrLaunch(dial, launch, tc.limit)
		client.Close()
		server.Close()
		if (err != nil) != tc.wantError || starts != tc.launches || (!tc.wantError && got != client) {
			t.Errorf("attempts=%d launches=%d err=%v", calls, starts, err)
		}
	}
}
