#!/usr/bin/env python3
"""Ritual dev server — static files only.

Auth, data, and generation live in the cloud now (ADR-007–009 in ritual.md):
- Supabase: accounts, Postgres, RLS
- PowerSync: browser SQLite sync
- Vercel function + AI SDK: study/verse generation

This file just serves `web/` and lists saved studies locally. Stdlib-only.
"""

import http.server
import json
import os
import re
from pathlib import Path

PORT = 7475
WEB_DIR = Path(__file__).parent / "public"
STUDIES_DIR = WEB_DIR / "studies"


def extract_meta(md_text, filepath):
    """Pull title, date, query from markdown content."""
    default_title = filepath.stem.replace("_", " ").title()
    title = default_title
    date = ""
    query = ""
    for line in md_text.split("\n"):
        line = line.strip()
        if line.startswith("# ") and title == default_title:
            title = line[2:].strip()
        m = re.search(r"generated\s+(\d{4}-\d{2}-\d{2})", line)
        if m:
            date = m.group(1)
        m = re.search(r'Query:\s*"(.+?)"', line)
        if m:
            query = m.group(1)
    return {"title": title, "date": date, "query": query}


class RitualHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def send_json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(body))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        # Sink for the ambient background producer's frame pushes — the
        # multi-tab bg relay is dormant, so answer silently (clean console).
        if self.path.startswith("/api/bg/"):
            self.send_response(204)
            self.end_headers()
            return
        self.send_error(404)

    def do_GET(self):
        try:
            if self.path == "/api/status":
                self.send_json({"online": True, "mode": "static-dev", "api": "cloud"})
            elif self.path == "/api/studies":
                self.handle_list_studies()
            elif self.path.startswith("/api/study/"):
                self.handle_get_study()
            else:
                super().do_GET()
        except BrokenPipeError:
            pass

    def handle_list_studies(self):
        studies = []
        if STUDIES_DIR.exists():
            for f in sorted(STUDIES_DIR.glob("*.md"), key=lambda p: p.stat().st_mtime):
                md = f.read_text(errors="replace")
                meta = extract_meta(md, f)
                studies.append({
                    "id": f.stem,
                    "title": meta["title"],
                    "date": meta["date"],
                    "query": meta["query"],
                    "file": f.name,
                    "mtime": f.stat().st_mtime,
                })
        self.send_json(studies)

    def handle_get_study(self):
        name = self.path.split("/api/study/", 1)[1]
        name = name.replace("/", "").replace("..", "")
        if not name.endswith(".md"):
            name += ".md"
        path = STUDIES_DIR / name
        if not path.exists():
            self.send_error(404)
            return
        body = path.read_text(errors="replace").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/markdown; charset=utf-8")
        self.send_header("Content-Length", len(body))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        if args and "/api/" in str(args[0]):
            super().log_message(format, *args)


if __name__ == "__main__":
    os.chdir(WEB_DIR)
    server = http.server.ThreadingHTTPServer(("", PORT), RitualHandler)
    print(f"[ritual] Static dev server on http://localhost:{PORT}")
    print(f"[ritual] Studies dir: {STUDIES_DIR}")
    print(f"[ritual] Auth/data/generation live on Supabase + Vercel (ADR-007..009).")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[ritual] Stopped.")
