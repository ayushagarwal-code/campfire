// The native host relays framed messages. Chromium and Campfire own the
// download protocol and independently validate its contents.
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	extensionOrigin = "chrome-extension://omkaehimbmhlijoikmondbmblhnanbmn/"
	maxMessage      = 64 * 1024
)

var errFrame = errors.New("invalid native message")

func authorized(args []string) bool {
	if len(args) == 0 || args[0] != extensionOrigin {
		return false
	}
	if len(args) == 1 {
		return true
	}
	if len(args) != 2 {
		return false
	}
	value, ok := strings.CutPrefix(args[1], "--parent-window=")
	_, err := strconv.ParseUint(value, 10, 64)
	return ok && err == nil
}

// Never use a session file as an arbitrary path, even if the file is damaged.
func sessionID(r io.Reader) (string, error) {
	b, err := io.ReadAll(io.LimitReader(r, 65))
	if err != nil || len(b) != 64 {
		return "", errors.New("invalid browser session")
	}
	for _, c := range b {
		if !(c >= 'a' && c <= 'f' || c >= '0' && c <= '9') {
			return "", errors.New("invalid browser session")
		}
	}
	return string(b), nil
}

func readFrame(r io.Reader) ([]byte, error) {
	var header [4]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return nil, err
	}
	n := binary.LittleEndian.Uint32(header[:])
	if n == 0 || n > maxMessage {
		return nil, errFrame
	}
	frame := make([]byte, 4+n)
	copy(frame, header[:])
	body := frame[4:]
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, errFrame
	}
	if !utf8.Valid(body) || !json.Valid(body) || bytes.TrimSpace(body)[0] != '{' {
		return nil, errFrame
	}
	return frame, nil
}

func writeFrame(w io.Writer, frame []byte) error {
	n, err := w.Write(frame)
	if err == nil && n != len(frame) {
		return io.ErrShortWrite
	}
	return err
}

func forward(dst io.Writer, src io.Reader) error {
	for {
		frame, err := readFrame(src)
		if err != nil {
			return err
		}
		if err := writeFrame(dst, frame); err != nil {
			return err
		}
	}
}

func relay(in io.Reader, out io.Writer, connect func() (io.ReadWriteCloser, error)) error {
	// Opening a port alone should never launch the desktop app.
	first, err := readFrame(in)
	if err != nil {
		return err
	}
	pipe, err := connect()
	if err != nil {
		return err
	}
	defer pipe.Close()
	if err := writeFrame(pipe, first); err != nil {
		return err
	}
	// End the process as soon as either peer disappears, even if the other
	// peer is blocked on a read. Do not replay messages after a disconnect.
	done := make(chan error, 2)
	go func() { done <- forward(out, pipe) }()
	go func() { done <- forward(pipe, in) }()
	return <-done
}

func connectOrLaunch(dial func() (io.ReadWriteCloser, error), launch func() error, wait time.Duration) (io.ReadWriteCloser, error) {
	if pipe, err := dial(); err == nil {
		return pipe, nil
	}
	if err := launch(); err != nil {
		return nil, err
	}
	deadline := time.Now().Add(wait)
	for delay := 40 * time.Millisecond; ; delay = min(2*delay, 400*time.Millisecond) {
		left := time.Until(deadline)
		if left <= 0 {
			return nil, errors.New("desktop connection timed out")
		}
		time.Sleep(min(delay, left))
		if pipe, err := dial(); err == nil {
			return pipe, nil
		}
	}
}
