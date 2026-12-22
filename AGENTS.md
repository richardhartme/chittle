<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Design language

Read `docs/design-language.md` before building, modifying, or reviewing any page, UI component, form, drawer, chart, illustration, or CSS. Chittle uses plain semantic CSS in `src/app/globals.css` with its `:root` custom properties and shared UI primitives (black ink, 2px outlines, flat pop-colour panels, hard hover-lift shadows, light/dark themes) — no CSS frameworks or component libraries.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `richardhartme/chittle`, using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels are used as they are: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
