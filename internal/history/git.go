package history

import (
	"bytes"
	"context"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

type repo struct {
	ctx      context.Context
	git, dir string
}

func openRepo(ctx context.Context, path string) (*repo, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	git, err := exec.LookPath("git")
	if err != nil || !filepath.IsAbs(git) {
		return nil, errors.New("Git ist nicht im PATH verfügbar. Bitte installiere Git ab Version 2.31.")
	}
	dir, err := filepath.Abs(path)
	if err != nil || path == "" {
		return nil, errors.New("Ungültiger Repository-Pfad.")
	}
	if _, err := os.Stat(filepath.Join(dir, ".git")); err != nil {
		if _, err := os.Stat(filepath.Join(dir, "HEAD")); err != nil {
			return nil, errors.New("Hier wurde kein Git-Repository gefunden. Bitte wähle den Projektordner.")
		}
	}
	return &repo{ctx: ctx, git: git, dir: dir}, nil
}

func (r *repo) command(input []byte, args ...string) *exec.Cmd {
	flags := []string{"--no-pager", "--no-replace-objects", "-C", r.dir,
		"-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "-c", "core.hooksPath=" + os.DevNull,
		"-c", "diff.external=", "-c", "protocol.allow=never", "-c", "core.quotePath=false"}
	cmd := exec.CommandContext(r.ctx, r.git, append(flags, args...)...)
	hideWindow(cmd)
	for _, v := range os.Environ() {
		if !strings.HasPrefix(strings.ToUpper(v), "GIT_") {
			cmd.Env = append(cmd.Env, v)
		}
	}
	// Honor the user's existing safe.directory settings. Never add trust
	// exceptions or alter the user's system, global or repository config.
	cmd.Env = append(cmd.Env, "GIT_ATTR_NOSYSTEM=1", "GIT_ALLOW_PROTOCOL=", "GIT_OPTIONAL_LOCKS=0",
		"GIT_TERMINAL_PROMPT=0", "GIT_NO_LAZY_FETCH=1", "GIT_CEILING_DIRECTORIES="+filepath.Dir(r.dir))
	if len(input) > 0 {
		cmd.Stdin = bytes.NewReader(input)
	}
	return cmd
}

func (r *repo) run(input []byte, limit int, args ...string) ([]byte, error) {
	var out []byte
	err := r.read(input, limit, func(reader io.Reader) error {
		var err error
		out, err = io.ReadAll(reader)
		return err
	}, args...)
	return out, err
}

func (r *repo) read(input []byte, limit int, consume func(io.Reader) error, args ...string) error {
	cmd := r.command(input, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		if r.ctx.Err() != nil {
			return r.ctx.Err()
		}
		return errors.New("Git konnte nicht gestartet werden.")
	}
	reader := &io.LimitedReader{R: stdout, N: int64(limit + 1)}
	readErr := consume(reader)
	if readErr != nil || reader.N == 0 {
		_ = cmd.Process.Kill()
	}
	err = cmd.Wait()
	if r.ctx.Err() != nil {
		return r.ctx.Err()
	}
	if reader.N == 0 {
		return errTooLarge
	}
	if readErr != nil || err != nil {
		if args[0] == "rev-parse" {
			return errors.New("Git kann den aktuellen Stand nicht lesen. Prüfe, ob das Repository Commits enthält und Git dem Ordner vertraut.")
		}
		return errFormat
	}
	return nil
}

func validID(s string) bool {
	if len(s) != 40 && len(s) != 64 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

// Use NUL-delimited raw paths; even tabs and newlines are legal on Unix.
func parseTree(out []byte) (map[string]string, error) {
	files := make(map[string]string)
	for _, row := range strings.Split(string(out), "\x00") {
		if row == "" {
			continue
		}
		idx := strings.IndexByte(row, '\t')
		if idx < 0 {
			return nil, errFormat
		}
		fields, p := strings.Fields(row[:idx]), row[idx+1:]
		if len(fields) != 3 || !validID(fields[2]) {
			return nil, errFormat
		}
		if strings.HasPrefix(fields[0], "100") && eligible(p) {
			files[p] = fields[2]
		}
	}
	return files, nil
}

func parseLog(out []byte, limit int) ([]frame, error) {
	parts := strings.Split(string(out), "\x00")
	frames := make([]frame, 0, limit)
	var f *frame
	changes := 0
	for len(parts) > 0 {
		s := strings.TrimPrefix(parts[0], "\n")
		parts = parts[1:]
		switch {
		case s == "":
		case s == "commit":
			if len(parts) < 4 || !validID(parts[0]) || len(frames) >= limit {
				return nil, errFormat
			}
			c := Commit{Hash: parts[0], Date: parts[1], Author: shorten(parts[2], 120), Subject: shorten(parts[3], 500)}
			frames = append(frames, frame{commit: c, edits: map[string]edit{}})
			f = &frames[len(frames)-1]
			parts = parts[4:]
		case f == nil:
			return nil, errFormat
		case s[0] == ':':
			// --raw records come before --numstat in the same commit.
			fields := strings.Fields(s)
			if len(parts) < 1 || len(fields) != 5 || !validID(fields[3]) {
				return nil, errFormat
			}
			path := parts[0]
			parts = parts[1:]
			if !eligible(path) {
				continue
			}
			changes++
			if changes > maxChanges {
				return nil, errTooLarge
			}
			e := edit{}
			if strings.HasPrefix(fields[1], "100") {
				e.id = fields[3]
			}
			f.edits[path] = e
		default:
			stat := strings.SplitN(s, "\t", 3)
			if len(stat) != 3 {
				return nil, errFormat
			}
			path := stat[2]
			e, ok := f.edits[path]
			if !ok {
				continue
			}
			if stat[0] == "-" {
				// NUL-free UTF-8 files can have their text diffs disabled
				// in .gitattributes. In this case only sizes are available.
				e.added, e.removed = -1, -1
				f.edits[path] = e
				continue
			}
			added, err1 := strconv.Atoi(stat[0])
			removed, err2 := strconv.Atoi(stat[1])
			if err1 != nil || err2 != nil || added < 0 || removed < 0 {
				return nil, errFormat
			}
			e.added, e.removed = added, removed
			f.edits[path] = e
		}
	}
	if len(frames) != limit {
		return nil, errFormat
	}
	return frames, nil
}

func shorten(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return strings.ToValidUTF8(s[:max], "") + "…"
}
