# CLS Studio

Multi-workflow Instructional Design Studio built for Google Cloud Learning Services (CLS).

## Workflows

1. **Partner Enablement (HTML5)** (active): Articulate Rise-style course authoring, isolated Git branch downloads and worktree Desks, live Reader and 16:9 Stage preview, CLS Style and Authoring Gate linting, 3-lens Peer Review Studio, and Stage 4 GCS bundling / Course Map generation.
2. **Google Skills Studio (GSS)** (modular slot ready for Phase 2).
3. **General ID Work** (modular slot ready for Phase 2).

## Run locally

```bash
python3 /usr/local/google/home/jafitzgerald/cls-studio/server.py
```

Open `http://127.0.0.1:8790/` in your browser.

## Workspace safety

- Desk 1 (`/usr/local/google/home/jafitzgerald/Partner enablement github`) is strictly read-only at the server layer.
- Downloading branches or starting new courses always creates an isolated Git worktree under `~/worktrees/`.
- Every file edit creates an automatic SQLite Undo snapshot before writing to disk.
