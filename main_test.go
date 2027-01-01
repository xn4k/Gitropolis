package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestGitHubNames(t *testing.T) {
	for in, want := range map[string]string{
		"octocat/Hello-World":                     "octocat/Hello-World",
		"https://github.com/go-test/lib_1.2.git/": "go-test/lib_1.2",
		"github.com/test-org/.github":             "test-org/.github",
		"git@github.com:octocat/test":             "",
		"http://github.com/name/repo":             "",
		"https://user@github.com/name/repo":       "",
		"https://github.com.evil.com/name/repo":   "",
		"https://github.com/org/repo?test=1":      "",
		"https://github.com/name/repo/tree/main":  "",
		"org/..":                                  "",
		"org/":                                    "",
		"org/a%20b":                               "",
		"org/../name":                             "",
		"C:/Dev/Gitropolis":                       "",
		"./user/repo":                             "",
	} {
		if got := githubName(in); got != want {
			t.Errorf("githubName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestLocalRequests(t *testing.T) {
	const host = "127.0.0.1:4178"
	const origin = "http://" + host
	const jsonType = "application/json"
	handler := localHandler(host, 5)
	for _, tt := range []struct {
		method, authority, path, origin, mime, body string
		status                                      int
	}{
		{"GET", host, "/", "", "", "", 200},
		{"GET", host, "/api/health", "", "", "", 200},
		{"GET", "localhost:4178", "/api/health", "", "", "", 200},
		{"GET", "other.test:4178", "/", "", "", "", 403},
		{"GET", host, "/api/analyze", "", "", "", 405},
		{"POST", host, "/api/pick", "http://other.test", jsonType, "{}", 403},
		{"POST", "other.test:4178", "/api/pick", "http://other.test:4178", jsonType, "{}", 403},
		{"POST", host, "/api/pick", origin, "text/plain", "{}", 415},
		{"POST", host, "/api/analyze", "", jsonType, "{}", 403},
		{"POST", host, "/api/analyze", origin, jsonType, "null", 400},
		{"POST", host, "/api/analyze", origin, jsonType, "{}{}", 400},
		{"POST", host, "/api/analyze", origin, jsonType, strings.Repeat("x", 17000), 400},
		{"POST", host, "/api/analyze", origin, jsonType + "; charset=utf-8", `{"repo":"https://example.com/repo"}`, 400},
	} {
		request := httptest.NewRequest(tt.method, "http://"+tt.authority+tt.path, strings.NewReader(tt.body))
		request.Header.Set("Content-Type", tt.mime)
		request.Header.Set("Origin", tt.origin)
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, request)
		if res.Code != tt.status {
			t.Errorf("%s %s host %s origin %s: got %d, want %d", tt.method, tt.path, tt.authority, tt.origin, res.Code, tt.status)
		}
		if tt.status >= 400 {
			var data map[string]string
			if json.Unmarshal(res.Body.Bytes(), &data) != nil || data["error"] == "" {
				t.Error("API error must include a JSON error message")
			}
		}
	}
}

func TestLocalImport(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Grüne Stadt")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "beispiel.go"), []byte("package beispiel\n"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{
		{"init", "--template=", "-b", "main"},
		{"add", "beispiel.go"},
		{"-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "Beginn"},
	} {
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		for _, v := range os.Environ() {
			if !strings.HasPrefix(strings.ToUpper(v), "GIT_") {
				cmd.Env = append(cmd.Env, v)
			}
		}
		cmd.Env = append(cmd.Env, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %s (%v)", args, out, err)
		}
	}
	body, _ := json.Marshal(map[string]string{"repo": dir})
	const host = "127.0.0.1:4178"
	r := httptest.NewRequest("POST", "http://"+host+"/api/analyze", strings.NewReader(string(body)))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "http://"+host)
	w := httptest.NewRecorder()
	localHandler(host, 5).ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"name":"Grüne Stadt"`) ||
		!strings.Contains(w.Body.String(), `"path":"beispiel.go"`) {
		t.Fatalf("unexpected result %d %q", w.Code, w.Body)
	}
}

func TestPublicImport(t *testing.T) {
	if os.Getenv("GITROPOLIS_TEST_GITHUB") != "1" {
		t.Skip("Opt in with GITROPOLIS_TEST_GITHUB=1 to fetch a public example from GitHub")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	city, err := analyze(ctx, "golang/example", 3)
	if err != nil {
		t.Fatal(err)
	}
	if city.Name != "golang/example" || len(city.Commits) != 3 || len(city.Commits[2].Files) == 0 {
		t.Fatal("missing data from public repository")
	}
}
