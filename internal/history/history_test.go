package history

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func runGit(t *testing.T, dir string, args ...string) string {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir, "-c", "user.name=Test User", "-c", "user.email=dev@example.org", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"}, args...)...)
	for _, v := range os.Environ() {
		if !strings.HasPrefix(strings.ToUpper(v), "GIT_") {
			cmd.Env = append(cmd.Env, v)
		}
	}
	cmd.Env = append(cmd.Env, "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_NOSYSTEM=1")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %s (%v)", args, out, err)
	}
	return strings.TrimSuffix(string(out), "\n")
}

func writeFile(t *testing.T, dir, path, body string) {
	t.Helper()
	full := filepath.Join(dir, path)
	if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(body), 0644); err != nil {
		t.Fatal(err)
	}
}

func testRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	runGit(t, dir, "init", "-b", "main")
	writeFile(t, dir, "hello world.go", "package zero\n")
	writeFile(t, dir, "src/file.txt", "ABC\n123")
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", "Commît 1")
	writeFile(t, dir, "hello world.go", "package test\nfunc main(){ if true{} }")
	runGit(t, dir, "rm", "src/file.txt")
	runGit(t, dir, "commit", "-am", "Commit 2")
	runGit(t, dir, "commit", "--allow-empty", "-m", "Empty")
	return dir
}

func TestAnalyze(t *testing.T) {
	dir := testRepo(t)
	city, err := Analyze(context.Background(), dir, 20)
	if err != nil {
		t.Fatal(err)
	}
	if city.Total != 3 || city.Branch != "main" || len(city.Commits) != 3 {
		t.Fatal(city)
	}
	c := city.Commits
	if c[0].Subject != "Commît 1" || c[0].Author != "Test User" || !validID(c[0].Hash) {
		t.Fatalf("metadata %+v", c[0])
	}
	if _, err := time.Parse(time.RFC3339, c[0].Date); err != nil {
		t.Fatal(err)
	}
	if c[0].Added != 3 || len(c[0].Files) != 2 || c[1].Added != 2 || c[1].Removed != 3 || c[1].Files[0].Delta != 3 || c[2].Files[0].Delta != 0 || c[2].Files[0].Changes != 2 {
		t.Fatal(city)
	}
	city, err = Analyze(context.Background(), dir, 2)
	if err != nil {
		t.Fatal(err)
	}
	if city.Total != 3 || len(city.Commits) != 2 || city.Commits[0].Files[0].Changes != 1 || city.Commits[0].Removed != 3 {
		t.Fatal(city)
	}
}

func TestMergeAndDetached(t *testing.T) {
	dir := t.TempDir()
	runGit(t, dir, "init", "-b", "main")
	writeFile(t, dir, "base.go", "package main\n")
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", "Seed")
	runGit(t, dir, "checkout", "-b", "topic")
	writeFile(t, dir, "branch.txt", "first\nsecond\n")
	runGit(t, dir, "add", ".")
	runGit(t, dir, "commit", "-m", "Side branch")
	runGit(t, dir, "checkout", "main")
	writeFile(t, dir, "base.go", "package main\n// updated\n")
	runGit(t, dir, "commit", "-am", "Main")
	runGit(t, dir, "merge", "--no-ff", "topic", "-m", "Merge topic")
	runGit(t, dir, "checkout", "--detach", "HEAD")
	writeFile(t, dir, "base.go", "Uncommitted")
	writeFile(t, dir, "untracked.go", "Nope")
	before := runGit(t, dir, "status", "--porcelain")
	city, err := Analyze(context.Background(), dir, 20)
	if err != nil {
		t.Fatal(err)
	}
	if city.Total != 3 || city.Branch != "HEAD" || len(city.Commits) != 3 {
		t.Fatal(city)
	}
	if city.Commits[1].Subject != "Main" {
		t.Fatal(city)
	}
	c := city.Commits[2]
	if c.Subject != "Merge topic" || c.Added != 2 || c.Removed != 0 || len(c.Files) != 2 || c.Files[0].Lines != 2 || c.Files[1].Changes != 1 || c.Files[1].Delta != 2 {
		t.Fatal(c)
	}
	if after := runGit(t, dir, "status", "--porcelain"); after != before {
		t.Fatalf("working tree changed from %q to %q", before, after)
	}
}

func TestExclusions(t *testing.T) {
	dir := t.TempDir()
	runGit(t, dir, "init", "-b", "main")
	files := map[string]string{
		"src/Überblick.md":                 "one line",
		"old.BIN":                          "file\x00noise",
		"cache.txt":                        "\xffinvalid utf8",
		"bundle.js":                        strings.Repeat("a", maxFileSize+1),
		"lfs.ptr":                          "version https://git-lfs.github.com/spec/v1\noid sha256:000\nsize 0\n",
		"pnpm-lock.yaml":                   "lock",
		"folder/node_modules/lib/index.js": "generated",
		".env.local":                       "ignored",
		"empty":                            "",
	}
	for name, value := range files {
		writeFile(t, dir, name, value)
	}
	runGit(t, dir, "add", "-f", ".")
	runGit(t, dir, "commit", "-m", "Files")
	city, err := Analyze(context.Background(), dir, 1)
	if err != nil {
		t.Fatal(err)
	}
	c := city.Commits[0]
	if c.Added != 1 || len(c.Files) != 2 || c.Files[0].Lines != 0 || c.Files[1].Path != "src/Überblick.md" {
		t.Fatal(c)
	}
}

func TestCancellationAndLimits(t *testing.T) {
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Analyze(canceled, ".", 1); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation: %v", err)
	}
	for _, n := range []int{-1, 0, maxFrames + 1} {
		if _, err := Analyze(context.Background(), ".", n); err == nil {
			t.Errorf("accepted limit %d", n)
		}
	}
	if _, err := Analyze(context.Background(), t.TempDir(), 1); err == nil {
		t.Fatal("accepted non-repository")
	}
}

func TestMetric(t *testing.T) {
	if got := measure([]byte("if iffy && (x || y)\nfor (;;){}\n")); !got.text || got.lines != 2 || got.complexity != 5 {
		t.Fatal(got)
	}
	if got := measure([]byte(strings.Repeat("x\n", 25))); got.complexity != 2 || got.lines != 25 {
		t.Fatal(got)
	}
	for _, path := range []string{"id_rsa", "data/private.key", "src/foo.min.js", "src/foo.generated.go", "assets/large.png", "credentials.json", "dist/index.js", "examples/config/.env", "node_modules/app/main.ts"} {
		if eligible(path) {
			t.Errorf("accepted %q", path)
		}
	}
}

func TestMarkers(t *testing.T) {
	positive := []string{"// TODO", "    # FIXME: test", "/* HACK */", "TODO: check", "x(); // TODO(user)", " * FIXME", "<!-- HACK -->", "-- TODO", "\tFIXME: one"}
	negative := []string{"# todo: x", "We should remove TODO items", "TODO was mentioned", "HACKER", "const todo = 1", "// TODO_list", "// FIXME2", "// a HACK appears", "https://TODO", "const x = \"HACK:\""}
	for _, s := range positive {
		if got := countMarkers([]byte(s)); got != 1 {
			t.Errorf("%q: got %d marker(s), expected 1", s, got)
		}
	}
	for _, s := range negative {
		if got := countMarkers([]byte(s)); got != 0 {
			t.Errorf("%q: unexpected marker", s)
		}
	}
	blobs := map[string]metric{"one": measure([]byte("// TODO")), "many": measure([]byte(strings.Join(positive, "\r\n"))), "none": measure([]byte(strings.Join(negative, "\n")))}
	frames := []frame{{edits: map[string]edit{"m": {id: "none"}}}, {edits: map[string]edit{"m": {id: "many"}}}, {}}
	city := City{}
	if err := city.replay(context.Background(), map[string]string{"m": "one"}, blobs, frames); err != nil {
		t.Fatal(err)
	}
	for i, want := range []int{1, len(positive), 0} {
		f := city.Commits[i].Files[0]
		if f.Markers != want {
			t.Fatalf("frame %d: %+v", i, f)
		}
		data, err := json.Marshal(f)
		if err != nil || strings.Contains(string(data), "\"markers\"") != (want != 0) {
			t.Fatalf("JSON omission: %s (%v)", data, err)
		}
	}
}

func TestVisiblePathLimit(t *testing.T) {
	blobs := map[string]metric{"x": {text: true}}
	// Four disjoint neighborhoods take turns occupying the same small city.
	frames := make([]frame, 4)
	last := []string{"deleted-before-first-frame"}
	for i := len(frames) - 1; i >= 0; i-- {
		edits := map[string]edit{}
		for _, p := range last {
			edits[p] = edit{}
		}
		last = nil
		for j := 0; j < maxVisiblePaths/len(frames); j++ {
			p := strconv.Itoa(i) + "/" + strconv.Itoa(j)
			edits[p] = edit{id: "x"}
			last = append(last, p)
		}
		frames[i].edits = edits
	}
	base := map[string]string{"deleted-before-first-frame": "x"}
	if err := new(City).replay(context.Background(), base, blobs, frames); err != nil {
		t.Fatal(err)
	}
	frames[0].edits["extra"] = edit{id: "x"}
	if err := new(City).replay(context.Background(), base, blobs, frames); !errors.Is(err, errTooLarge) {
		t.Fatalf("expected path limit, got %v", err)
	}
}
