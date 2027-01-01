package history

import (
	"bufio"
	"bytes"
	"io"
	"path"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

func eligible(p string) bool {
	if p == "" || len(p) > maxPath || !utf8.ValidString(p) {
		return false
	}
	p = strings.ToLower(p)
	segments := strings.Split(p, "/")
	for _, s := range segments {
		switch s {
		case "node_modules", "vendor", "dist", "target", "out", "build", "bin", "obj",
			"coverage", "__pycache__", ".venv", "venv", ".cache", ".git", ".next", ".nuxt",
			".output", ".idea", ".turbo", ".terraform", ".firebase", ".env", ".ssh", ".aws",
			"secrets", ".secrets", "generated":
			return false
		}
	}
	b := path.Base(p)
	switch b {
	case "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "go.sum", "bun.lockb",
		"id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", "credentials", ".netrc", ".npmrc", ".pypirc",
		"kubeconfig", "secret", ".secret":
		return false
	}
	if strings.HasPrefix(b, ".env.") || strings.Contains(b, "serviceaccount") ||
		strings.Contains(b, "service-account") || strings.Contains(b, ".min.") ||
		strings.Contains(b, ".generated.") || strings.HasSuffix(b, ".pb.go") ||
		strings.Contains(b, ".secret.") || strings.HasPrefix(b, "secrets.") ||
		strings.HasPrefix(b, "secret.") || strings.HasPrefix(b, "credentials.") {
		return false
	}
	switch path.Ext(b) {
	case ".map", ".lock", ".pem", ".key", ".p12", ".pfx", ".crt", ".cer", ".jks", ".env",
		".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".pdf", ".gz", ".tar",
		".zip", ".wasm", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".mov", ".mp3", ".wav",
		".exe", ".dll", ".so", ".db", ".sqlite":
		return false
	}
	return true
}

type metric struct {
	text                       bool
	lines, complexity, markers int
}

func (m metric) file(path string, changes, delta int) File {
	return File{Path: path, Lines: m.lines, Complexity: m.complexity, Changes: changes, Delta: delta, Markers: m.markers}
}

// This is a visual proxy for complexity, not a parser for any one language.
var branch = regexp.MustCompile(`\b(if|elif|case|when|for|while|catch|except|unless)\b|&&|\|\|`)

// Require a comment prefix or a stand-alone label followed by a colon.
// Most files can skip the regular expression entirely.
var marker = regexp.MustCompile(`(?m)(?:(?:(?:^|[ \t;)}])(?://+|/\*+|#+|--|<!--)|^[ \t]*\*+)[ \t]*(?:TODO|FIXME|HACK)\b|^[ \t]*(?:TODO|FIXME|HACK)[ \t]*:)`)

func countMarkers(data []byte) int {
	if !bytes.Contains(data, []byte("TODO")) && !bytes.Contains(data, []byte("FIXME")) && !bytes.Contains(data, []byte("HACK")) {
		return 0
	}
	n := 0
	for {
		match := marker.FindIndex(data)
		if match == nil {
			return n
		}
		n++
		// Keep the last letter so the next byte is not treated as a line start.
		data = data[match[1]-1:]
	}
}

func measure(data []byte) metric {
	if bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) || bytes.HasPrefix(data, []byte("version https://git-lfs.github.com/spec/v1")) {
		return metric{}
	}
	lines := bytes.Count(data, []byte{'\n'})
	if len(data) > 0 && data[len(data)-1] != '\n' {
		lines++
	}
	markers := countMarkers(data)
	complexity := 1 + lines/25
	for len(data) > 0 {
		match := branch.FindIndex(data)
		if match == nil {
			break
		}
		complexity++
		data = data[match[1]:]
	}
	return metric{text: true, lines: lines, complexity: complexity, markers: markers}
}

// Batch object reads avoid a Git process per file. Reject oversized blobs
// before requesting their content, then bound peak memory in the read loop.
func (r *repo) measure(blobs map[string]metric) error {
	if len(blobs) == 0 {
		return nil
	}
	if len(blobs) > maxChanges {
		return errTooLarge
	}
	var input bytes.Buffer
	for id := range blobs {
		input.WriteString(id + "\n")
	}
	sizes, err := r.run(input.Bytes(), 8<<20, "cat-file", "--batch-check")
	if err != nil {
		return err
	}
	input.Reset()
	total, objects := 0, 0
	for _, row := range strings.Split(string(sizes), "\n") {
		if row == "" {
			continue
		}
		f := strings.Fields(row)
		if len(f) != 3 || f[1] != "blob" || !validID(f[0]) {
			return errFormat
		}
		n, err := strconv.ParseInt(f[2], 10, 64)
		if err != nil || n < 0 {
			return errFormat
		}
		if n > maxFileSize {
			continue
		}
		total += int(n)
		objects++
		if total > maxBytes {
			return errTooLarge
		}
		input.WriteString(f[0] + "\n")
	}
	if input.Len() == 0 {
		return nil
	}
	return r.read(input.Bytes(), total+objects*100, func(reader io.Reader) error {
		out := bufio.NewReader(reader)
		buf := make([]byte, maxFileSize+1)
		for i := 0; i < objects; i++ {
			if err := r.ctx.Err(); err != nil {
				return err
			}
			row, err := out.ReadSlice('\n')
			if err != nil {
				return errFormat
			}
			f := strings.Fields(string(row))
			if len(f) != 3 || f[1] != "blob" || !validID(f[0]) {
				return errFormat
			}
			n, err := strconv.Atoi(f[2])
			if err != nil || n < 0 || n > maxFileSize {
				return errFormat
			}
			if _, err := io.ReadFull(out, buf[:n+1]); err != nil || buf[n] != '\n' {
				return errFormat
			}
			blobs[f[0]] = measure(buf[:n])
		}
		if _, err := out.ReadByte(); err != io.EOF {
			return errFormat
		}
		return nil
	}, "cat-file", "--batch")
}
