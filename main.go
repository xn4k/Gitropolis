// Gitropolis serves its embedded UI and analyzes repositories on this computer.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"gitropolis/internal/history"
)

//go:embed web/dist
var web embed.FS

func main() {
	log.SetFlags(0)
	port := flag.Int("port", 4178, "Lokaler Port (0 für automatische Auswahl)")
	noOpen := flag.Bool("no-open", false, "Browser nicht öffnen")
	export := flag.String("export", "", "Lokales Git-Repository analysieren und JSON ausgeben")
	limit := flag.Int("limit", 80, "Maximale Anzahl der Commits")
	flag.Parse()
	if *limit < 1 || *limit > 240 {
		log.Fatal("Bitte zwischen 1 und 240 Commits wählen.")
	}
	if *export != "" {
		city, err := history.Analyze(context.Background(), *export, *limit)
		if err != nil {
			log.Fatal(err)
		}
		if err := json.NewEncoder(os.Stdout).Encode(city); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *port < 0 || *port > 65535 {
		log.Fatal("Der Port muss zwischen 0 und 65535 liegen.")
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(*port))
	if err != nil && *port != 0 {
		listener, err = net.Listen("tcp4", "127.0.0.1:0")
	}
	if err != nil {
		log.Fatal(err)
	}
	host := listener.Addr().String()
	server := http.Server{
		Handler:           localHandler(host, *limit),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      5 * time.Minute,
		IdleTimeout:       time.Minute,
	}
	url := "http://" + host + "/"
	fmt.Printf("Gitropolis  %s\nZum Beenden Strg+C drücken.\n", url)
	if !*noOpen && runtime.GOOS == "windows" {
		go func() {
			launcher := filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe")
			if err := exec.Command(launcher, "url.dll,FileProtocolHandler", url).Run(); err != nil {
				log.Println("Bitte die Adresse im Browser öffnen.")
			}
		}()
	}
	log.Fatal(server.Serve(listener))
}

func writeJSON(w http.ResponseWriter, status int, value interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func localHandler(host string, limit int) http.Handler {
	// Windows file associations can label JS modules as text/plain.
	mime.AddExtensionType(".js", "text/javascript; charset=utf-8")
	mime.AddExtensionType(".mp3", "audio/mpeg")
	root, err := fs.Sub(web, "web/dist")
	if err != nil {
		panic(err)
	}
	ui := http.FileServer(http.FS(root))
	alias := strings.Replace(host, "127.0.0.1", "localhost", 1)
	busy := make(chan struct{}, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
		w.Header().Set("Cache-Control", "no-store")
		// Reject DNS rebinding and cross-origin requests to local files or OS dialogs.
		if r.Host != host && r.Host != alias {
			fail(w, http.StatusForbidden, "Nur lokale Verbindungen sind möglich.")
			return
		}
		switch r.URL.Path {
		case "/api/health":
			if r.Method != http.MethodGet {
				fail(w, http.StatusMethodNotAllowed, "GET erforderlich.")
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		case "/api/pick", "/api/analyze":
			if r.Method != http.MethodPost {
				fail(w, http.StatusMethodNotAllowed, "POST erforderlich.")
				return
			}
		default:
			if strings.HasPrefix(r.URL.Path, "/api/") {
				fail(w, http.StatusNotFound, "Unbekannte Anfrage.")
				return
			}
			ui.ServeHTTP(w, r)
			return
		}
		if r.Header.Get("Origin") != "http://"+r.Host {
			fail(w, http.StatusForbidden, "Bitte Gitropolis direkt im lokalen Browser öffnen.")
			return
		}
		if typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || typ != "application/json" {
			fail(w, http.StatusUnsupportedMediaType, "JSON erforderlich.")
			return
		}
		var input *struct{ Repo string }
		body := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
		body.DisallowUnknownFields()
		if body.Decode(&input) != nil || input == nil || body.Decode(new(interface{})) != io.EOF {
			fail(w, http.StatusBadRequest, "Ungültige Anfrage.")
			return
		}
		select {
		case busy <- struct{}{}:
			defer func() { <-busy }()
		default:
			fail(w, http.StatusConflict, "Eine andere Anfrage läuft noch. Bitte kurz warten.")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
		defer cancel()
		if r.URL.Path == "/api/pick" {
			path, err := pickFolder(ctx)
			if err != nil {
				fail(w, http.StatusInternalServerError, "Ordnerauswahl nicht verfügbar. Bitte den lokalen Pfad eingeben.")
				return
			}
			writeJSON(w, http.StatusOK, map[string]string{"repo": path})
			return
		}
		city, err := analyze(ctx, strings.TrimSpace(input.Repo), limit)
		switch {
		case ctx.Err() != nil:
			fail(w, http.StatusRequestTimeout, "Zeitlimit erreicht. Bitte ein kleineres Repository wählen.")
		case err != nil:
			fail(w, http.StatusBadRequest, err.Error())
		default:
			writeJSON(w, http.StatusOK, city)
		}
	})
}

var githubPattern = regexp.MustCompile(`^(?i:https://github\.com/|github\.com/)?([a-zA-Z0-9][a-zA-Z0-9-]{0,38})/([a-zA-Z0-9_.-]{1,104})/?$`)

func githubName(input string) string {
	m := githubPattern.FindStringSubmatch(input)
	if m == nil {
		return ""
	}
	name := strings.TrimSuffix(m[2], ".git")
	if name == "" || name == "." || name == ".." || len(name) > 100 {
		return ""
	}
	return m[1] + "/" + name
}

func analyze(ctx context.Context, input string, limit int) (*history.City, error) {
	repo := githubName(input)
	if input == "" || strings.HasPrefix(strings.ReplaceAll(input, `\`, "/"), "//") ||
		(repo == "" && strings.Contains(input, "://")) {
		return nil, errors.New("Bitte einen lokalen Pfad oder eine öffentliche GitHub-Adresse eingeben.")
	}
	if git, err := exec.LookPath("git"); err != nil || !filepath.IsAbs(git) {
		return nil, errors.New("Git wurde nicht gefunden. Bitte Git installieren und Gitropolis neu starten.")
	}
	if repo == "" {
		info, err := os.Stat(input)
		if err != nil || !info.IsDir() {
			return nil, errors.New("Ordner nicht gefunden. Bitte den lokalen Pfad oder die GitHub-Adresse prüfen.")
		}
		return history.Analyze(ctx, input, limit)
	}
	tmp, err := os.MkdirTemp("", "gitropolis-*")
	if err != nil {
		return nil, errors.New("Temporärer Ordner konnte nicht erstellt werden.")
	}
	defer os.RemoveAll(tmp)
	// Keep one extra parent for the diff of the oldest visible snapshot.
	if err := download(ctx, tmp, repo, limit+1); err != nil {
		return nil, err
	}
	city, err := history.Analyze(ctx, filepath.Join(tmp, "repo"), limit)
	if err != nil {
		return nil, err
	}
	city.Name = repo
	return city, nil
}

// A public clone must never use local URL rewrites, credential helpers, hooks
// or an interactive login. Only the canonical HTTPS origin can be contacted.
func download(parent context.Context, tmp, repo string, depth int) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	args := []string{"-c", "credential.helper=", "-c", "http.followRedirects=false",
		"-c", "http.lowSpeedLimit=1000", "-c", "http.lowSpeedTime=30"}
	if runtime.GOOS == "windows" {
		args = append(args, "-c", "http.sslBackend=schannel")
	}
	args = append(args, "clone", "--template=", "--quiet", "--no-checkout", "--no-recurse-submodules",
		"--single-branch", "--no-tags", "--depth", strconv.Itoa(depth), "--", "https://github.com/"+repo+".git", "repo")
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = tmp
	for _, entry := range os.Environ() {
		key := strings.ToUpper(strings.SplitN(entry, "=", 2)[0])
		if !strings.HasPrefix(key, "GIT_") && key != "SSH_ASKPASS" && key != "HOME" && key != "USERPROFILE" && key != "XDG_CONFIG_HOME" {
			cmd.Env = append(cmd.Env, entry)
		}
	}
	cmd.Env = append(cmd.Env, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_TERMINAL_PROMPT=0",
		"GIT_ALLOW_PROTOCOL=https", "HOME="+tmp, "USERPROFILE="+tmp, "XDG_CONFIG_HOME="+tmp)
	done := make(chan error, 1)
	go func() { done <- cmd.Run() }()
	// A shallow history can still contain a very large tree of binary assets.
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case err := <-done:
			if err != nil {
				return errors.New("GitHub-Import fehlgeschlagen. Prüfe die Internetverbindung und ob das Repository öffentlich und erreichbar ist.")
			}
			return nil
		case <-ticker.C:
			var size int64
			filepath.Walk(filepath.Join(tmp, "repo", ".git", "objects"), func(_ string, info os.FileInfo, err error) error {
				if err == nil && info.Mode().IsRegular() {
					size += info.Size()
				}
				return nil
			})
			if size > 256<<20 {
				cancel()
				<-done
				return errors.New("Das Repository ist zu groß für den GitHub-Import. Bitte eine lokale Kopie öffnen.")
			}
		}
	}
}

func pickFolder(ctx context.Context) (string, error) {
	if runtime.GOOS != "windows" {
		return "", errors.New("Windows erforderlich")
	}
	// No request data is passed to the PowerShell interpreter.
	const dialog = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.ShowInTaskbar = $false
$owner.TopMost = $true
$owner.Opacity = 0
$owner.Show()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Gitropolis - Lokales Git-Repository auswaehlen'
$dialog.ShowNewFolderButton = $false
if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Write($dialog.SelectedPath) }
$dialog.Dispose()
$owner.Dispose()`
	ps := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	data, err := exec.CommandContext(ctx, ps, "-NoProfile", "-NonInteractive", "-STA", "-Command", dialog).Output()
	return strings.TrimSpace(string(data)), err
}
