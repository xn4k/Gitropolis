// Package history translates first-parent Git history into complete city frames.
package history

import (
	"context"
	"errors"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

type City struct {
	Name    string   `json:"name"`
	Branch  string   `json:"branch"`
	Total   int      `json:"total"`
	Commits []Commit `json:"commits"`
}

type Commit struct {
	Hash    string `json:"hash"`
	Date    string `json:"date"`
	Author  string `json:"author"`
	Subject string `json:"subject"`
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	Files   []File `json:"files"`
}

type File struct {
	Path       string `json:"path"`
	Lines      int    `json:"lines"`
	Complexity int    `json:"complexity"`
	Changes    int    `json:"changes"`
	Delta      int    `json:"delta"`
	Markers    int    `json:"markers,omitempty"`
}

const (
	maxFrames       = 240
	maxFiles        = 2500
	maxVisiblePaths = 6000
	maxEntries      = 250000
	maxChanges      = 75000
	maxPath         = 1024
	maxFileSize     = 1 << 20
	maxBytes        = 128 << 20
)

var (
	errTooLarge = errors.New("Das Projekt ist für diese Ansicht zu groß. Versuche weniger Commits oder ein kleineres Repository.")
	errFormat   = errors.New("Die Git-Daten konnten nicht gelesen werden. Bitte prüfe das Repository und deine Git-Version (mindestens 2.31).")
)

type edit struct {
	id             string // An empty ID deletes this path.
	added, removed int
}

type frame struct {
	commit Commit
	edits  map[string]edit
}

// Analyze only reads committed data. Path identity is deliberately stable across
// snapshots. A rename is a demolition and new construction at another address.
func Analyze(ctx context.Context, repoPath string, limit int) (*City, error) {
	if limit <= 0 || limit > maxFrames {
		return nil, errors.New("Bitte wähle zwischen 1 und 240 Commits.")
	}
	repo, err := openRepo(ctx, repoPath)
	if err != nil {
		return nil, err
	}
	out, err := repo.run(nil, 8192, "rev-parse", "HEAD", "--abbrev-ref", "HEAD")
	if err != nil {
		return nil, err
	}
	head := strings.Split(strings.TrimSpace(string(out)), "\n")
	if len(head) != 2 || !validID(head[0]) {
		return nil, errFormat
	}
	// Pin the entire read to one hash, even if HEAD moves during analysis.
	hash, branchName := head[0], head[1]
	out, err = repo.run(nil, 128, "rev-list", "--count", "--first-parent", hash, "--")
	if err != nil {
		return nil, err
	}
	n, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil || n < 1 {
		return nil, errFormat
	}
	if limit > n {
		limit = n
	}
	city := &City{
		Name: strings.TrimSuffix(filepath.Base(repo.dir), ".git"), Branch: branchName,
		Total: n, Commits: make([]Commit, 0, limit),
	}
	out, err = repo.run(nil, 24<<20, "log", "--first-parent", "--diff-merges=first-parent",
		"--root", "--raw", "--numstat", "--no-renames", "--no-abbrev", "--no-color",
		"--no-show-signature", "--no-notes", "--no-textconv", "--no-ext-diff",
		"--no-use-mailmap", "--encoding=UTF-8", "-z", "--format=commit%x00%H%x00%cI%x00%an%x00%s%x00",
		"--max-count="+strconv.Itoa(limit), hash, "--")
	if err != nil {
		return nil, err
	}
	frames, err := parseLog(out, limit)
	if err != nil {
		return nil, err
	}
	base := make(map[string]string)
	if limit < n {
		// Start *before* the first displayed commit. This preserves its true
		// additions and deletions instead of counting the whole tree as new.
		out, err = repo.run(nil, 8<<20, "ls-tree", "-rz", "--full-tree", hash+"~"+strconv.Itoa(limit))
		if err != nil {
			return nil, err
		}
		base, err = parseTree(out)
		if err != nil {
			return nil, err
		}
	}
	blobs := make(map[string]metric)
	for _, id := range base {
		blobs[id] = metric{}
	}
	for _, f := range frames {
		for _, e := range f.edits {
			if e.id != "" {
				blobs[e.id] = metric{}
			}
		}
	}
	if err := repo.measure(blobs); err != nil {
		return nil, err
	}
	if err := city.replay(ctx, base, blobs, frames); err != nil {
		return nil, err
	}
	return city, nil
}

func (city *City) replay(ctx context.Context, base map[string]string, blobs map[string]metric, frames []frame) error {
	live := make(map[string]File)
	// The renderer reserves one plot for every path ever visible in this window.
	visible := make(map[string]struct{})
	for path, id := range base {
		if m := blobs[id]; m.text {
			live[path] = m.file(path, 0, 0)
		}
	}
	entries := 0
	for i := len(frames) - 1; i >= 0; i-- {
		if err := ctx.Err(); err != nil {
			return err
		}
		c := frames[i].commit
		for p, e := range frames[i].edits {
			prev, existed := live[p]
			m := blobs[e.id]
			switch {
			case !m.text:
				delete(live, p)
				if existed {
					c.Removed += prev.Lines
				}
			case !existed:
				live[p] = m.file(p, 1, m.lines)
				c.Added += m.lines
			default:
				added, removed := e.added, e.removed
				// A custom Git attribute can force text diffs to be binary.
				if added < 0 || added-removed != m.lines-prev.Lines {
					added, removed = m.lines, prev.Lines
				}
				c.Added += added
				c.Removed += removed
				live[p] = m.file(p, prev.Changes+1, added+removed)
			}
		}
		entries += len(live)
		if len(live) > maxFiles || entries > maxEntries {
			return errTooLarge
		}
		c.Files = make([]File, 0, len(live))
		for p, f := range live {
			visible[p] = struct{}{}
			if len(visible) > maxVisiblePaths {
				return errTooLarge
			}
			c.Files = append(c.Files, f)
			if f.Delta != 0 {
				f.Delta = 0
				live[p] = f
			}
		}
		sort.Slice(c.Files, func(i, j int) bool { return c.Files[i].Path < c.Files[j].Path })
		city.Commits = append(city.Commits, c)
	}
	if entries == 0 {
		return errors.New("In diesen Commits wurden keine darstellbaren Textdateien gefunden.")
	}
	return nil
}
