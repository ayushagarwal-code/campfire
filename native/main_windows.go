package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

func dial() (io.ReadWriteCloser, error) {
	data, err := os.UserConfigDir()
	if err != nil || !filepath.IsAbs(data) {
		return nil, errors.New("no local profile")
	}
	session, err := os.Open(filepath.Join(data, "Campfire", "browser-session"))
	if err != nil {
		return nil, err
	}
	defer session.Close()
	id, err := sessionID(session)
	if err != nil {
		return nil, err
	}
	name := `\\.\pipe\campfire-` + id
	path, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return nil, err
	}
	// Overlapped I/O allows simultaneous reads and writes on one handle.
	// Request anonymous security quality of service, preventing a pipe server
	// from impersonating the Chrome or Edge native host.
	const securitySQOSPresent = 0x00100000
	handle, err := syscall.CreateFile(path, syscall.GENERIC_READ|syscall.GENERIC_WRITE,
		0, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_OVERLAPPED|securitySQOSPresent, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(handle), name), nil
}

func launch() error {
	bridge, err := os.Executable()
	if err != nil {
		return err
	}
	app := filepath.Join(filepath.Dir(bridge), "..", "Campfire.exe")
	cmd := exec.Command(app, "--browser-download")
	cmd.Dir = filepath.Dir(app)
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func main() {
	if !authorized(os.Args[1:]) {
		os.Exit(1)
	}
	err := relay(os.Stdin, os.Stdout, func() (io.ReadWriteCloser, error) {
		return connectOrLaunch(dial, launch, 9*time.Second)
	})
	// Only protocol frames may appear on stdout. Never log downloads, paths
	// or the session name to the browser.
	if err != nil && !errors.Is(err, io.EOF) {
		os.Exit(1)
	}
}
