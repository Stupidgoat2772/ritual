# Ritual deployment

Production runs on the NUC (Tailscale `100.99.198.12`) at
`/home/damian/apps/ritual`, port 7475. Caddy on the VPS fronts it.

- `ritual.service` — systemd unit. Note it runs `npm ci && npm run build`
  before start, so a restart picks up new files (including new `public/`).
- `Caddyfile` — public doors for app, relay, and API.

Host sequence:

```bash
# from the repo root
npm ci
npm run build
sudo systemctl restart ritual
```

Secrets: `/run/levi/env` is materialized at unit start from an age-encrypted
file on the host; never commit `.env` or keys. `levi-api` is a separate docker
service — see the Levi repo's `deploy/` folder.

For UI-only changes to existing `public/` files you can also copy them into
`/home/damian/apps/ritual/public/` and restart (or rebuild) — bump the `?v=`
cache-bust tag in `public/index.html` first.
