//go:build !windows
// +build !windows

package history

import "os/exec"

func hideWindow(cmd *exec.Cmd) {}
