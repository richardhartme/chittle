# Chittle Design Language

Authoritative reference for Chittle's visual design, UI primitives, interaction patterns, and copy conventions. Apply this whenever building or modifying a page, component, form, drawer, chart, illustration, or stylesheet.

Token values live in `:root` at the top of `src/app/globals.css` — that block is the single source of truth for raw colour values, radii, and page width.

## Aesthetic: black ink and flat pop colour

- **Crisp ink on flat surfaces.** Full-strength ink (`--ink`) on pure white (`--bg` in light mode) with thick `2px` outlines (`--line`), chunky geometric display type (`Schibsted Grotesk`), and flat colour fills.
- **Hard shadows, never blur or gradients.** Interactive elements elevate on hover by shifting up-left onto a solid offset shadow (`4px 4px 0` for buttons, `6px 6px 0` for clickable cards). Surfaces and UI chrome stay flat — avoid drop-shadow blur, glassmorphism, or decorative gradients. (The sole scoped exception is `.interviewer-background`, which applies a soft webcam depth-of-field blur to its editorial room illustration so the flat-ink `Bubble` foreground reads cleanly.)
- **Colour carries meaning, words say it too.** Reserve the four pop colours for semantic emphasis (verdicts, readiness, coaching, focus, hover lift). Always pair colour with text or structural cues (e.g. dashed outlines for gaps, `▲`/`▼` arrows for score changes).
- **Desktop-web first, gracefully responsive.** Primary content fits within `--page: 1000px` (`1180px` on the landing page) and adapts cleanly at `720px` and `640px`.

## Styling architecture

- **Plain semantic CSS only.** All app styles live in `src/app/globals.css`; landing-only layout lives in `src/app/_landing/landing.css` (building on `globals.css` tokens and primitives). Do not introduce CSS frameworks, CSS-in-JS, or third-party UI/icon libraries.
- **Reuse before adding.** Compose existing primitives (`.stack`, `.row`, `.card`, `.page-header`, `.tag`, `.button`, `.panel`, `.drawer`) and shared components (`src/components/`, `src/app/library/[id]/drawer.tsx`) before creating new CSS classes.
- **Dynamic inline styles only.** Use `style={{ ... }}` strictly for runtime geometry or per-item custom properties (bar widths, tick offsets, `--fill`, `--share`, `--height`, or SVG `fill`). Keep static visual styling in CSS classes.

## Colour system & theming

### Theme switching

Chittle supports Light (default), Dark, and System themes via CSS `light-dark()` tokens controlled by `color-scheme` on `:root` (`data-theme="dark"` or `data-theme="system"`, applied pre-hydration by `THEME_SCRIPT` in `src/lib/theme.ts`).

- Style with semantic custom properties from `src/app/globals.css` so every new component works in both themes automatically without reading theme state in React.
- Never hardcode hex colours for app surfaces, borders, or text.

### Semantic roles (`src/app/globals.css` `:root`)

| Role           | Tokens                                                  | Use for                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces       | `--bg`, `--surface`, `--well`                           | Page canvas (`--bg`), cards and inputs (`--surface`), quiet inset boxes inside cards (`--well`: stat tiles, follow-up rows, JD text, rewrite items, coverage links)                                                                               |
| Ink & text     | `--heading`, `--ink`, `--text`, `--muted`               | Headings and icons (`--heading` / `--ink`), body copy (`--text`), timestamps, hints, and captions (`--muted`)                                                                                                                                     |
| Lines & tracks | `--line`, `--border`, `--field`, `--track`, `--soft`    | Primary `2px` card/button outlines (`--line`), internal dividers and subtle borders (`--border`), rest-state input/tag/chip borders (`--field`), unfilled bars and chart hatch ground (`--track`), lilac-tinted hover/selected surface (`--soft`) |
| Actions        | `--accent`, `--accent-text`                             | High-contrast inverted primary buttons and active filter chips                                                                                                                                                                                    |
| Status         | `--positive`, `--danger`, `--danger-soft`, `--backdrop` | Positive score deltas and save confirmations (`--positive`), errors, destructive actions, downward deltas, and recording alerts (`--danger` / `--danger-soft`), modal dialog scrim (`--backdrop`)                                                 |

### Pop colours & semantic meanings

The four pop colours are identical in light and dark themes and always carry `--pop-ink` (`#14111b`) for text, icons, and outlines:

- **`--pop-lilac`**: Default hover lift shadow (`--lift`), text selection, input focus ring, "Meets bar" verdict panel, dashboard average band, selected toggle controls (`speak-times`, `competency-chip.selected`).
- **`--pop-mint`**: Positive and ready states — "Exceeds bar" verdict panel, covered competency badge, `ready` ("Interview-ready") Story badge, live microphone level meter.
- **`--pop-sun`**: Coaching and active rehearsal — Coach insights card, suggested opening callout, recording Cue card (`.cue-card`), `practising` Story badge, `BrandMark` fill.
- **`--pop-coral`**: Attention, gaps/warnings, and closing CTA — "Below bar" verdict panel, destructive button hover shadow, landing closing CTA panel.

### Flat colour panels (dark-mode invariant)

Use `.panel` paired with `.lilac`, `.mint`, `.sun`, or `.coral` (or `.cue-card` for the yellow rehearsal cue card) for coloured cards and bands.

- Panels stay light with `--pop-ink` ink in **both** light and dark themes.
- **Why `.panel` is mandatory:** Next.js compiles `light-dark()` into custom properties resolved on `<html>`, so setting `color-scheme: light` alone on a coloured container does not flip its child tokens. `.panel` and `.cue-card` explicitly override `--surface`, `--well`, `--text`, `--heading`, `--ink`, `--line`, `--muted`, `--border`, `--accent`, `--accent-text`, and set `--lift: #ffffff` so button hover shadows remain visible against the coloured background.

### Data-visualisation tokens

- **Seven dimension colours:** `--dimension-substance`, `--dimension-structure`, `--dimension-conciseness`, `--dimension-confidence`, `--dimension-pronunciation`, `--dimension-filler`, `--dimension-pace`. Apply the dimension key class (`substance`, `structure`, `conciseness`, `confidence`, `pronunciation`, `fillerRate`, `pace`) to `.dimension-card`, `.composition-segment`, `.drawer`, or `.dimension-key` to bind `--dimension`.
- **Rhythm / pace scales:** `--scale-outer`, `--scale-near`, `--scale-ideal`, `--pace-speech`, `--pace-rush`, `--pace-drag` — validated for colour-blind separation against `--surface`.

## Typography & copy

### Type scale

- **Font:** `Schibsted Grotesk` (`--font-grotesk`, loaded in `src/app/layout.tsx`), body `1.0625rem` (`17px`), `line-height: 1.6`.
- **Headings:** Bold, tight negative tracking (`-0.025em` to `-0.04em`), tight line height (`1.02`–`1.12`). `h1` scales fluidly (`clamp(2.25rem, 5.5vw, 3.5rem)`, weight `900`, `text-wrap: balance`); `h2` is `1.6rem` weight `800`.
- **Display numerals:** Hero scores (`.score-composition .score strong`, `.dashboard-average strong`) and timers (`.countdown`) use `4.5rem`–`5rem`, weight `900`, tracking `-0.04em`, `line-height: 1`, paired with muted denominator (`/1000`).
- **Question / topic display:** `.topic` uses `clamp(1.6rem, 4vw, 2.4rem)`, weight `800`, `text-wrap: balance`.
- **Figures:** Apply `font-variant-numeric: tabular-nums` on aligned tables and tabular score lists only. Ordered list `::marker` keeps `font-variant-numeric: normal` because tabular digits are unusually wide in Schibsted Grotesk.

### Copy, spelling & vocabulary

- **British English** throughout UI copy and comments: `Practise` (verb), `practice` (noun, e.g. "All practices"), `practising`, `colour`, `Analysing…`.
- **Domain vocabulary:** Use the exact terms defined in `GLOSSARY.md` (`Target Role`, `Role Brief`, `Story`, `Story Bank`, `Cue card`, `Retake`, `Bar signal`, `Coach insights`, `Speaker`).
- **Tone:** Direct, calm, and coaching-oriented. State facts plainly; avoid hype or filler.
- **Punctuation:**
  - Middle dot (`·`) between inline metadata (`17 Nov 2026 · 1:16 · 873/1000`).
  - Unicode ellipsis (`…`) on pending states and placeholders (`Saving…`, `Analysing…`, `Choose a question…`).
  - `→` for score progression or rewrites (`587 → 873`); `←` for back-navigation links (`← Library`).

## Layout & surface primitives

- **App shell (`src/app/layout.tsx`):** Centered `.site-header` (`BrandMark` + wordmark left, `SiteNav` + `ThemeToggle` right), `<main className="container">`, minimal `.site-footer`. Dynamic page content streams inside `<Suspense>`.
- **Page header (`.page-header` / `.dashboard-header`):** Left side holds `<h1>` and optional `<p className="muted">` subtitle; right side holds the page's single primary CTA link/button.
- **Vertical & horizontal rhythm:**
  - `.stack`: vertical flex column (`gap: 0.9rem` inside cards; `.container > .stack` automatically widens to `1.25rem`; non-card `section.stack` under `.container > .stack` gets `margin-top: 1.75rem`).
  - `.row`: wrapping flex row (`gap: 0.75rem`, `align-items: center`) for button groups, metadata rows, and horizontal form controls.
- **Cards (`.card`):** `background: var(--surface)`, `border: 2px solid var(--line)`, `border-radius: var(--radius)` (`10px`), `padding: 1.5rem`. Direct `.card` children of `.stack` drop their bottom margin so the stack gap controls spacing.
- **Quiet inset boxes:** Use `background: var(--well)`, `border-radius: var(--radius-sm)` (`6px`), and `1px solid var(--border)` when nesting items inside a card (e.g. `.follow-up-item`, `.coverage-story-link`, `.brief-edit-item`, `.stats div`, `.sub-score-feedback`).
- **Section dividers:** Separate major sub-sections inside a card or drawer with `border-top: 2px solid var(--border)` and `padding-top: 1rem`–`1.25rem`.
- **Dashed outlines:** Use `border-style: dashed` (`.coverage-row-gap`, `.coverage-gap-badge`) to represent an unfilled gap or missing item.
- **Radii:** `--radius` (`10px`) for cards, panels, videos, and menus; `--radius-sm` (`6px`) for inputs, buttons, filter chips, and inset wells; `4px` for compact `.tag` / status badges; `999px` for thin pill bars and slider tracks.

## Components & interactive patterns

### Buttons & links

- **Hierarchy:** One `.primary` button/link per form or section (`--accent` fill, `--accent-text` ink); default `<button>` / `.button` for secondary actions (`2px solid var(--line)`, `--surface` fill); `.danger` for destructive actions (`--danger` border/text, `--danger-soft` hover, `--pop-coral` lift); `.link-button` for borderless low-emphasis controls (Sign out, inline disclosure toggles).
- **Hover lift:** Full-size action buttons (`button:not([class])`, `.button`, `.primary`, `.danger`) lift `translate(-2px, -2px)` with `box-shadow: 4px 4px 0 var(--lift, var(--pop-lilac))` and press flat on `:active`. Clickable cards (`.recording-list .card`, `.story-list .card`, `.dimension-card`, `.coach-card`) lift `translate(-3px, -3px)` with `6px 6px 0 var(--lift, var(--pop-lilac))`. Override `--lift` to match semantic context (e.g. `var(--dimension)` on dimension cards, `#ffffff` on `.panel`). Compact/icon/toggle buttons with custom classes stay grounded.
- **Pending & destructive forms:** Use `SubmitButton` (`src/components/submit-button.tsx`) or `useActionState` `pending` state to disable submit buttons and show a gerund label (`Saving…`). Wrap destructive deletes in `ConfirmDeleteForm` (`src/components/confirm-delete-form.tsx`).

### Forms

- Nest inputs inside `<label>` (column flex, `gap: 0.35rem`, `font-weight: 500`). For horizontal radio/checkbox options use `.choice` or `.competency-option` (selectable card using `:has(:checked)`).
- Inputs, selects, and textareas share `2px solid var(--field)`, `--radius-sm`, `min-height: 2.8rem`, darkening to `--line` on hover and highlighting with `border-color: var(--ink)` + `box-shadow: 0 0 0 3px var(--pop-lilac)` on `:focus-visible`.
- Show validation/action errors with `<p className="error" role="alert">` and save confirmations with `role="status"` in `--positive`.

### Tags, filters & toggles

- **`.tag`:** Compact metadata pill (`4px` radius, `1.5px solid var(--field)`). Semantic tags fill with pop colours + `--line` border + `--pop-ink` (mint for covered/ready, sun for practising, `--track` for draft, dashed `--line` for gap).
- **Page filters (`FilterChipGroup` in `src/components/filter-chip-group.tsx`):** URL-backed `<Link scroll={false}>` chips using `aria-current="true"` (active chip fills with `--accent` / `--accent-text`). Keep page-level filters in search params so reloads and browser back preserve state.
- **Toggle controls:** Use `aria-pressed` (`.speak-times button[aria-pressed="true"]`, `CompetencyPicker` `.competency-chip.selected`) filled with `--pop-lilac`, `--line` border, and `--pop-ink` text.

### Clickable lists & progressive disclosure

- **Card lists (`.recording-list`, `.story-list`, `RecordingListItem`):** `<li className="card">` with `padding: 0` wrapping a full-bleed `<Link>` so the entire card is clickable and lifts on hover.
- **Disclosure:** Use native `<details>` / `<summary>` for secondary reference blocks (chart tables, job descriptions, ideal-version steps) and `aria-expanded` / `aria-controls` buttons for inline collapsible panels (sub-score feedback, cue card notes).

### Drawers (modals)

- Slide-in right-hand native `<dialog className="drawer">` (`width: min(34rem, 100vw)`, `100dvh`, `border-inline-start: 2px solid var(--line)`, `--backdrop` scrim; full-screen `100vw` at `<= 640px`).
- Always use `useDrawer` and `DrawerCloseButton` (`src/app/library/[id]/drawer.tsx`) so focus returns to the opener on close, Escape closes cleanly, and backdrop clicks only close when pointer-down started on the backdrop (preventing text-selection drags from dismissing).
- Trigger cards are `<button type="button" aria-haspopup="dialog">` with a right-aligned `ChevronIcon`.

## Illustrations, icons & charts

- **Speech-bubble characters (`src/components/illustrations.tsx`):** `Bubble` represents the "interview panel" (`shape`: `round | square | wide`; `mouth`: `smile | flat | wry | open | talking`; optional `glasses`, `raisedBrow`, `flip`, `look`). Used sparingly for brand identity (`BrandMark`), landing scenes, dashboard average band, empty states (`.dashboard-empty`), and `BarSignalCard`. Always `aria-hidden="true"`.
- **Scribbles (`Scribble`):** Loose `3px` round-cap pen strokes (`loops`, `wave`, `spring`) tucked into corners of large flat colour panels, hidden on small screens when clear space disappears.
- **Icons (`src/components/icons.tsx`, `src/components/dimension-icons.tsx`, `src/components/theme-toggle.tsx`):** Hand-authored inline `<svg>` on `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `strokeWidth="2"`, `strokeLinecap="round"`, `strokeLinejoin="round"`, `aria-hidden="true"`.
- **Charts:** Hand-built responsive SVGs sized with `useWidth` (`src/components/use-width.ts`) and coloured exclusively through CSS classes/tokens.
  - Represent unscored headroom out of a fixed maximum with 45° diagonal hatching (`--track` + `--border`), matching `.composition-bar` and `ScoreHistoryChart`.
  - Pair every chart with an accessible `<title>` / `aria-labelledby`, a `.chart-legend`, and a collapsible `<details className="chart-table">` data table when plotting multi-series or historical values.

## Motion, responsiveness & accessibility

- **Breakpoints:**
  - `720px`: `.site-nav` folds behind `.nav-toggle` into a bordered dropdown panel (`box-shadow: 6px 6px 0 var(--pop-lilac)`), and `ThemeToggle` moves inside the menu with visible text labels.
  - `640px`: multi-column grids collapse to single column, `.dimension-card` switches from grid tile to compact horizontal row, `dialog.drawer` widens to `100vw`, and non-essential controls (like `.audio-volume`) hide.
- **Reduced motion:** Every transition, hover `transform`, or `@keyframes` animation must be turned off inside `@media (prefers-reduced-motion: reduce)` in `src/app/globals.css`.
- **Focus & semantics:**
  - Preserve global `:focus-visible` (`3px` lilac outline) and form focus rings (`0 0 0 3px var(--pop-lilac)`).
  - Use `.sr-only` for screen-reader labels on icon-only controls and score context.
  - Use `aria-labelledby` on sections/dialogs, `aria-live="polite"` on polling/async status, `role="alert"` on errors, and `role="status"` on save confirmations.

## Pre-ship checklist for UI changes

Verify every item before finishing a new feature, page, or UI change:

1. **Primitives reused:** Built with `globals.css` classes and existing shared components rather than duplicating styles or adding a CSS/icon dependency.
2. **Both themes verified:** Uses `:root` custom properties; any coloured surface uses `.panel.<colour>` (or `.cue-card`) so text and hover shadows stay legible in dark mode.
3. **Interactive states & reduced motion:** Action buttons and clickable cards follow the hover-lift pattern (or stay intentionally grounded for compact controls), and any new motion is handled in `@media (prefers-reduced-motion: reduce)`.
4. **Responsive layout:** Works cleanly at `720px` and `640px` without horizontal overflow.
5. **Copy & glossary:** Uses British English and exact `GLOSSARY.md` terms.
6. **Accessible:** Semantic HTML, visible keyboard focus, `aria-*` wiring, and non-colour text/structural cues for every status.
