#!/usr/bin/env python3
"""build-brain-html.py — pack the brain visualizer into one self-contained file.

Reads public/data/graph3d.json + public/brain-viz.js and writes
public/brain.html: a single file with the graph data embedded and the WebGL
renderer inlined. Open it anywhere — double-click it from disk, or serve it;
no server, no dependencies, no chrome. Nothing but the brain.

Usage (from the ritual repo root):
    python3 scripts/build-brain-html.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data" / "graph3d.json"
RENDERER = ROOT / "public" / "brain-viz.js"
OUT = ROOT / "public" / "brain.html"

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Levi Brain</title>
<style>
  html, body { margin: 0; height: 100%; background: #02030a; overflow: hidden; }
  #brain-viz { position: fixed; inset: 0; width: 100vw; height: 100vh; display: block; }
</style>
</head>
<body>
<canvas id="brain-viz"></canvas>
<script>
window.GRAPH_DATA = __GRAPH__;
__RENDERER__
</script>
</body>
</html>
"""


def main() -> None:
    graph = json.loads(DATA.read_text())
    renderer = RENDERER.read_text()
    # Strip the shebang-free module wrapper is not needed; the renderer is a
    # plain IIFE that reads window.GRAPH_DATA when present.
    compact_graph = json.dumps(graph, separators=(",", ":"))
    html = PAGE.replace("__GRAPH__", compact_graph).replace("__RENDERER__", renderer)
    OUT.write_text(html)
    print(f"wrote {OUT} ({len(html) / 1024:.0f} KB) — open it directly or visit /brain.html")


if __name__ == "__main__":
    main()
