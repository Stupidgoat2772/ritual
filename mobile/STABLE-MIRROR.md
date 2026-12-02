# Ritual Mobile (Levi Mobile) — stable mirror

This `mobile/` subdir is the **stable snapshot** of the Levi/Ritual mobile
app, versioned with the Ritual repo so it rides the same deploy loop to the
NUC (`levi-sync` → auto-pull → whatever the operator builds next).

## Two homes, one direction

| Home | Role |
|---|---|
| `ritual/mobile/` (this) | stable mirror — deploys to the server; builds of record |
| `~/Desktop/ENGRAM/Projects/Programs/levi-mobile` (dev box) | active development (org repo `flowforge-development/levi-mobile`) |

**Sync direction is dev → stable, at milestones only.** Update this dir by
copying the dev project (exclude `node_modules`, `.git`, `android/*/build`,
`android/.gradle`), never by editing here. No divergence fixes — this copy is
disposable, regenerate-from-dev is the intended repair.

## Why it lives here

The app is client-only on the backend side (relay + Supabase), but it will
grow its own mobile-specific surface (push keys, device endpoints, release
channel metadata). Being in the Ritual repo means: one deploy loop, one
host (NUC), one ops story.

## Rebuild recipe (on any machine with Android tooling)

```bash
cd mobile && npm install
npx cap sync android
cd android && ANDROID_HOME=… ./gradlew :app:assembleDebug
```
Full build/run/debug details in `README.md`; identity wiring in `SPEC.md`
and `dev-notes.md`.
