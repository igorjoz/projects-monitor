# Personal Project Monitor: Design Specification

> This file is the source of truth for the visual design. It sits alongside [`ROADMAP.md`](ROADMAP.md), which covers behaviour, data and APIs.
> If this file and the code disagree, update one of them in the same change.
> The UI language is **English**.

---

## Table of contents

1. [Design principles](#1-design-principles)
2. [Relationship to igorjoz.com](#2-relationship-to-igorjozcom)
3. [Color tokens](#3-color-tokens)
4. [Themes](#4-themes)
5. [Typography](#5-typography)
6. [Layout, spacing and surfaces](#6-layout-spacing-and-surfaces)
7. [Components](#7-components)
8. [Charts and data visualisation](#8-charts-and-data-visualisation)
9. [Loading, empty, error and stale states](#9-loading-empty-error-and-stale-states)
10. [Views](#10-views)
11. [Motion](#11-motion)
12. [Accessibility](#12-accessibility)
13. [Responsive behaviour](#13-responsive-behaviour)
14. [Copy and formatting](#14-copy-and-formatting)
15. [Icon mapping](#15-icon-mapping)
16. [Implementation checklist](#16-implementation-checklist)

---

## 1. Design principles

The interface should feel like a **crafted developer product**. It must not look like a generic admin template. It blends three directions:

| Direction | What we take | What we leave out |
|---|---|---|
| **A. Developer Command Center** (Linear, Vercel) | Precise hierarchy, quiet chrome, 1 px borders, monospace technical values, minimal charts, keyboard-friendly | Dense, cramped tables everywhere; tiny type |
| **B. Modern Bento Dashboard** | Modular card grid, cards of varied size, prominent logos, big confident numbers, generous gaps | Decorative tiles with no data; uneven, random layouts |
| **E. Living Developer Portfolio** | Personal voice, project names, descriptions and stacks up front, "live" signals (status, last commit) | Marketing fluff, stock imagery, testimonials |

**Rules**

1. **Content first.** Logos, names and live data are the decoration. Chrome stays neutral.
2. **Spacious, premium density.** Prefer fewer, larger elements over many small ones. When in doubt, add space or remove an element.
3. **Borders over shadows.** Use 1 px `border` lines on a `surface`. Shadows appear only on floating layers (popovers, dialogs, toasts).
4. **One accent.** Indigo (`primary`) is used for interaction and focus, and sparingly for emphasis. Status colors are only for status.
5. **Status is never color alone.** Every status has an icon, a label and a color (§7.1).
6. **Avoid** heavy gradients, neon glows, glassmorphism/backdrop blur, decorative or looping animation, emoji in the UI, and drop-shadowed cards.
   - Two gradients are allowed, both radial washes at most 6% opacity: one behind the public hero (§10.1, optional), and a status-tinted one behind the Project Details header (§10.4: `success`/`warning`/`danger`/`info` for operational/degraded/down/pending, none for paused and not monitored). They are the `status-wash-*` utilities in `globals.css`.
7. **Numbers are data.** Technical values (ms, %, SHA, dates and durations in tables) use Geist Mono with tabular figures.

---

## 2. Relationship to igorjoz.com

The public dashboard is an extension of Igor's personal site. It should feel like a sibling of that site, not a copy.

What we observed on igorjoz.com and reuse:

| Pattern | igorjoz.com | Here |
|---|---|---|
| Wordmark | "Igor Józefowicz" with subline "Software Engineer · Web & AI" | The public header uses the same wordmark and subline. A small divider follows, then "Monitor" in `text-muted`. |
| Calls to action | Plain text links with **↗** arrows | External links (app URL, repository, igorjoz.com) are text links ending in `↗` (Lucide `ArrowUpRight`). |
| Numbered lists | "01–04" process steps | Section eyebrows use mono numbering, e.g. `01 — Projects`, `02 — Activity`, on the public page only. |
| Tone | Short, declarative headlines ("Kod to dopiero początek.") | Hero "Always building." and terse captions (§14). |
| Footer | "© 2026 Igor Józefowicz", tagline, links (GitHub, LinkedIn) | "Designed & developed by Igor Józefowicz", a link to `igorjoz.com ↗`, and GitHub/LinkedIn icon links. |

> **To verify in M10:** the exact logo mark, accent color and typeface of igorjoz.com could not be read from the fetched page. If the site uses a logo image, add it (SVG, self-hosted) before the wordmark. If its accent differs noticeably from indigo, keep **Midnight & Indigo** here (it is a requirement) and match only the wordmark styling.

---

## 3. Color tokens

### 3.1 Semantic tokens

Components MUST use only these semantic tokens. They MUST NOT use raw hex values or Tailwind palette classes (`bg-indigo-500` is forbidden).

| Token | Role | Dark (default) | Light |
|---|---|---|---|
| `background` | Page background | `#0B1020` | `#F7F8FC` |
| `surface` | Cards, panels, table body | `#171E32` | `#FFFFFF` |
| `surface-raised` | Hover rows, inputs, nested panels, popovers | `#1D2540` | `#F1F3F9` |
| `surface-sunken` | Code/mono chips, uptime bar track | `#111729` | `#EEF1F7` |
| `border` | Default 1 px borders, dividers | `#29334D` | `#D9DEEA` |
| `border-strong` | Input borders, hovered card border | `#3A4566` | `#C3CADB` |
| `foreground` | Primary text | `#EEF2FF` | `#0F1426` |
| `muted` | Secondary text, labels, captions | `#929AB4` | `#5B6380` |
| `subtle` | Placeholder, disabled, decorative text (≥ 3:1; **not** for essential small text) | `#6B7494` | `#7A829C` |
| `primary` | Accent: links, primary buttons, focus, active nav | `#818CF8` | `#4F46E5` |
| `primary-hover` | | `#A5B4FC` | `#4338CA` |
| `primary-foreground` | Text/icon on a `primary` fill | `#0B1020` | `#FFFFFF` |
| `primary-subtle` | Selected chip/tab background | `rgba(129,140,248,0.14)` | `rgba(79,70,229,0.08)` |
| `success` | Operational | `#34D399` | `#047857` |
| `warning` | Degraded, stale data | `#FBBF24` | `#B45309` |
| `danger` | Down, destructive actions | `#FB7185` | `#BE123C` |
| `success-subtle` / `warning-subtle` / `danger-subtle` | Badge and banner backgrounds | the status color at 12% alpha | the status color at 8% alpha |
| `info` | Pending (neutral activity) | `#818CF8` (same as primary) | `#4F46E5` |
| `ring` | Focus ring | `#818CF8` | `#4F46E5` |
| `overlay` | Dialog backdrop | `rgba(5,8,18,0.72)` | `rgba(15,20,38,0.40)` |

Light-theme status colors are darker than their dark-theme counterparts so they reach AA on white. For example, `#047857` gives 5.5:1, whereas the plain emerald `#059669` would be only about 3.8:1.

### 3.2 Verified contrast (WCAG 2.x)

| Pair | Dark | Light | Requirement |
|---|---|---|---|
| `foreground` on `background` / `surface` | 16.9 / 14.8 | 17.2 / 18.3 | AA text ✔ |
| `muted` on `background` / `surface` / `surface-raised` | 6.8 / 5.9 / 5.4 | 5.6 / 5.9 / 5.4 | AA text ✔ |
| `primary` on `background` / `surface` | 6.4 / 5.6 | 5.9 / 6.3 | AA text ✔ |
| `primary-foreground` on `primary` | 6.4 | 6.3 | AA text ✔ |
| `success` on `surface` | 8.6 | 5.5 | AA ✔ |
| `warning` on `surface` | 9.9 | 5.0 | AA ✔ |
| `danger` on `surface` | 6.2 | 6.3 | AA ✔ |
| `subtle` on `surface` | 3.6 | 3.8 | UI/large only (≥ 3:1) |
| `border` on `surface` | 1.3 | — | Decorative. Interactive controls use `border-strong` plus a focus ring. |

### 3.3 Data-visualisation tokens

| Token | Dark | Light | Use |
|---|---|---|---|
| `chart-line` | `#818CF8` | `#4F46E5` | Average response time |
| `chart-band` | `rgba(129,140,248,0.16)` | `rgba(79,70,229,0.12)` | Min–max band |
| `chart-grid` | `#202842` | `#E6E9F2` | Horizontal grid lines (max 4) |
| `chart-axis` | `#6B7494` | `#7A829C` | Axis tick labels |
| `chart-threshold` | `#FBBF24` | `#B45309` | Degraded threshold line, dashed |
| `chart-area` | `rgba(129,140,248,0.07)` | `rgba(79,70,229,0.06)` | Flat fill under the average line (no gradient) |
| `bar-up` | `success` | `success` | Uptime segments |
| `bar-degraded` | `warning` | `warning` | |
| `bar-down` | `danger` | `danger` | |
| `bar-nodata` | `surface-sunken` + hatch | `surface-sunken` + hatch | No data (a real gap while monitored). The hatch is low contrast: `subtle` at 22%, 1.5 px lines every 6 px |
| `bar-before` | `surface-sunken` | `surface-sunken` | Not monitored yet: segments that end before the first check. Flat, no hatch |
| `bar-paused` | `border-strong` | `border-strong` | Paused |
| `bar-offline` | `subtle` + dotted outline | `subtle` + dotted outline | Monitor offline |

### 3.4 Implementation (Tailwind 4 + shadcn/ui)

`src/web/styles/globals.css` defines the CSS variables under `:root` (light) and `.dark` (dark). It exposes them through `@theme inline`, so the utilities `bg-surface`, `text-muted`, `border-border`, `text-success` and so on exist. shadcn variables are mapped onto the same tokens:

| shadcn variable | Our token |
|---|---|
| `--background` | `background` |
| `--foreground` | `foreground` |
| `--card` | `surface` |
| `--popover` | `surface-raised` |
| `--primary` | `primary` |
| `--primary-foreground` | `primary-foreground` |
| `--secondary` / `--accent` | `surface-raised` |
| `--muted` | `surface-raised` |
| `--muted-foreground` | `muted` |
| `--destructive` | `danger` |
| `--border` / `--input` | `border` / `border-strong` |
| `--ring` | `ring` |

Hex values appear **only** in `globals.css`. A Biome/grep check in CI fails when a `#[0-9a-f]{3,8}` literal appears in any `.tsx` file. The one allowed exception is the initials palette (§7.5), which lives in a single constants file.

---

## 4. Themes

- The three modes are **Dark** (default), **Light** and **System**. System follows `prefers-color-scheme` and reacts live to OS changes.
- The preference is stored in `localStorage['pm-theme']` as `'dark' | 'light' | 'system'`. With no stored value, the theme is **dark**, not System, because the brand is "Midnight".
- **No flash of the wrong theme.** A tiny inline script in `index.html` `<head>` runs before CSS paints. It reads the preference and sets `class="dark"` and `style="color-scheme: dark|light"` on `<html>`. The CSP allows that script by its SHA-256 hash, computed at build time by a small Vite plugin. No `unsafe-inline` is needed (ROADMAP §6.8).
- **ThemeToggle:** an icon button (`Sun`, `Moon`, `Monitor` icons) that opens a three-item menu, with the current choice checked. The `aria-label` is "Theme: Dark". It appears in the public header and the admin topbar.
- Images and logos aren't inverted. Monochrome Simple Icons render in `currentColor`, so they adapt (§7.4).

---

## 5. Typography

### 5.1 Families

- **Geist** (variable, `@fontsource-variable/geist`) for the whole UI.
- **Geist Mono** (variable, `@fontsource-variable/geist-mono`) for technical values: response times, percentages, SHAs, timestamps in tables, durations, HTTP codes, slugs, URLs in admin, and stat numbers.
- Both are self-hosted (bundled by Vite and served from our origin), with `font-display: swap`. Preload the Geist variable woff2 only.
- Every number shown as data gets `font-variant-numeric: tabular-nums` through a `.tnum` utility applied in `StatValue`, tables and badges.

### 5.2 Scale

| Token | Size / line height | Weight | Tracking | Use |
|---|---|---|---|---|
| `display` | 56/60 (mobile 40/44) | 600 | -0.03em | Public hero "Always building." |
| `h1` | 32/40 | 600 | -0.02em | Page titles (admin), project name on details |
| `h2` | 22/30 | 600 | -0.01em | Section titles |
| `h3` | 17/24 | 600 | -0.005em | Card titles |
| `body` | 15/24 | 400 | 0 | Default text |
| `body-sm` | 14/20 | 400 | 0 | Table cells, secondary text |
| `caption` | 12/16 | 500 | 0.01em | Labels, meta |
| `eyebrow` | 12/16 mono | 500 | 0.08em, uppercase | `01 — PROJECTS` section labels |
| `stat-xl` | 40/44 mono | 500 | -0.02em | Big numbers in bento stat cards |
| `stat` | 24/32 mono | 500 | -0.01em | Numbers in cards |
| `mono-sm` | 13/20 mono | 400 | 0 | ms, SHA, timestamps |

Rules:

- Keep text at no more than 2 weights per view (400 and 600; mono uses 500).
- Line length for descriptions is at most 70 characters (`max-w-prose`).
- Truncate card descriptions at 3 lines (public) or 2 lines (admin) with `line-clamp`. The full text appears on the details page.

---

## 6. Layout, spacing and surfaces

### 6.1 Spacing

Use a 4 px base grid and Tailwind's default spacing scale. The preferred steps are `1 2 3 4 6 8 10 12 16 20 24` (×4 px).

| Context | Value |
|---|---|
| Page horizontal padding | 24 px (mobile 16 px) |
| Section vertical gap | 64 px public; 40 px admin |
| Grid gap (bento) | 20 px (mobile 12 px) |
| Card padding | 24 px (compact admin card 20 px) |
| Stack of label → value | 4–8 px |
| Between card blocks (header, meta, footer) | 16–20 px |

### 6.2 Containers

- Public: `max-w-[1200px]` centred.
- Admin: `max-w-[1360px]`. The left sidebar is 240 px wide (≥ lg), and on mobile it becomes a top bar with a sheet menu.

### 6.3 Radii, borders, elevation

| Token | Value | Use |
|---|---|---|
| `radius-sm` | 6 px | Badges, chips, inputs |
| `radius-md` | 10 px | Buttons, small panels |
| `radius-lg` | 14 px | Cards |
| `radius-xl` | 20 px | Public hero stat cards, large bento tiles |
| Border | 1 px `border`. Hover on interactive cards uses `border-strong` | |
| Elevation | Cards have none. Popover, dialog and toast use `0 8px 24px -8px rgba(0,0,0,.45)` (dark) or `rgba(15,20,38,.12)` (light) | |

### 6.4 Bento grid

The grid has 12 columns at `lg` (≥1024 px), 6 at `md` (≥768 px) and 1 below that.

| Card | lg span | md span | Notes |
|---|---|---|---|
| Public stat card | 3 | 3 | 4 stats in one row |
| Public project card (default) | 4 | 3 | 3 per row |
| Public project card (featured: first `production` project by `sort_order`, or the manual top item) | 8 | 6 | Shows the 30-day uptime bar and a longer description |
| Admin summary stat | 3 | 3 | |
| Admin active incidents panel | 8 | 6 | |
| Admin recent activity panel | 4 | 6 | |
| Admin project card | 4 (xl: 3) | 3 | |

Cards in a row share the same height (`grid-auto-rows: 1fr` within a section). Card content is aligned in fixed zones: header, body and footer meta. This keeps rows looking orderly even when descriptions differ in length.

---

## 7. Components

All components are built on shadcn/ui primitives, restyled with our tokens. Names match ROADMAP §14.3.

### 7.1 StatusBadge and StatusDot

Every status is conveyed by an **icon, a label and a color**. In compact contexts, the dot plus a tooltip is allowed only next to visible text or inside a table row that also shows the label on hover/focus.

| Status | Label | Lucide icon | Color token | Badge style |
|---|---|---|---|---|
| `operational` | Operational | `CircleCheck` | `success` | `success-subtle` bg, `success` text |
| `degraded` | Degraded | `TriangleAlert` | `warning` | `warning-subtle` bg |
| `down` | Down | `CircleX` | `danger` | `danger-subtle` bg. The dot gets a 2 s gentle pulse only when `down`, disabled under reduced motion. |
| `pending` | Pending | `CircleDashed` | `info` | `primary-subtle` bg. Shows "Pending · verifying" when an unconfirmed failure exists (admin only). |
| `paused` | Paused | `CirclePause` | `muted` | `surface-raised` bg |
| `not_monitored` | Not monitored | `CircleMinus` | `subtle` | Outline only, no fill |

- The badge is 24 px tall, `radius-sm`, with a 14 px icon and the `caption` font.
- `StatusDot` is an 8 px circle, plus a 1 px ring for `not_monitored`, which is hollow.
- Badges announce status changes through `aria-live="polite"` in the admin details header only (§12).

### 7.2 StageBadge

The stage is neutral and must never look like a status. It uses an outline badge: `border` color, `muted` text, and a small leading glyph:

| Stage | Label | Glyph (Lucide) |
|---|---|---|
| idea | Idea | `Lightbulb` |
| development | Development | `Hammer` |
| mvp | MVP | `Rocket` |
| beta | Beta | `FlaskConical` |
| production | Production | `Globe` |
| maintenance | Maintenance | `Wrench` |
| archived | Archived | `Archive` (the card gets 70% opacity on logo and title) |

### 7.3 Project cards

**PublicProjectCard** (portfolio first):

```
┌──────────────────────────────────────────────┐
│ [LOGO 48]  Globemory                 ● Operational │
│            Production                         │
│                                              │
│ Interactive world-map journal for travellers │
│ with offline-first sync.                     │
│                                              │
│ [⚛ React] [TS TypeScript] [🐘 PostgreSQL] +2  │
│ ──────────────────────────────────────────── │
│ 99.98% · 30d   ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │
│ Last commit 2 hours ago   globemory.app ↗     │
└──────────────────────────────────────────────┘
```

- Header:
  - logo (48 px, `radius-md`)
  - name (`h3`)
  - stage underneath (`StageBadge`, small)
  - status badge right-aligned
- Body: description (3-line clamp).
- Stack row: up to 4 `TechBadge`s and a `+N` chip with a tooltip listing the rest.
- Footer, separated by a 1 px `border` top line:
  - uptime with a mini bar (30 segments, 6 px tall) — only if exposed
  - last commit relative time — only if exposed
  - the app URL hostname as a `↗` link
- Hidden fields **collapse**. Nothing shows "Hidden" or a placeholder. A card exposing only name and stage is still well-proportioned, because the footer disappears and the body takes its space.
- The whole card links to `/p/:slug` through a stretched-link pattern. The inner external links remain separately focusable.
- Hover: the border changes to `border-strong` and the title to `primary`. Nothing moves.

**AdminProjectCard** (operations first, compact):
- Header: logo 40 px, name, a visibility icon (`Globe` for public, `Lock` for private, with a tooltip), status badge.
- Meta grid (2×2, mono):
  - `Last check 34 s ago`
  - `412 ms`
  - `99.95% 7d`
  - `Last commit 3d ago`
- Footer actions (icon buttons with tooltips): Check now, Sync GitHub, Quick edit (popover), and a ⋯ menu (Edit, Pause/Resume, Open app ↗, Open repo ↗, Delete).
- Problems are shown inline as small `warning`/`danger` text lines, e.g. "GitHub sync failed · rate limited", "Email failed".

### 7.4 TechBadge

A 24 px chip, `radius-sm`, `surface-raised` bg, `border`. It shows a 14 px icon followed by the name in `caption`.

- **Icon color:** monochrome `currentColor` (`muted`) by default. On hover, or in the editor, the brand `hex` may be used **only** if contrast against the chip background is at least 3:1. Otherwise the icon stays monochrome. Default to monochrome on the public page for a calm look.
- With no icon, use a Lucide `Code2` fallback.

### 7.5 LogoAvatar

- Sizes: 24, 32, 40, 48 and 72 px. Shape: `radius-md` (rounded square, not a circle). A 1 px `border` sits inside.
- The image is rendered with `object-contain` on a `surface-raised` background, inset 12% on each side (the image is 76% of the avatar; percentage padding would follow the parent's width), so that favicons never touch the edges. An image that fails to load falls back to initials.
- **Initials fallback:** 1–2 letters, Geist 600, 40% of the size. A domain-like name (`igorjoz.com`, `www.my-app.dev`) drops its TLD and a leading `www` first, so `igorjoz.com` → `I`, not `IC`. The background comes from a hash of the slug into this fixed palette (dark / light): indigo `#3B3F8F`/`#E0E3FF`, teal `#1E5E5A`/`#D5F3EF`, violet `#4C3A7A`/`#ECE3FF`, slate `#334155`/`#E2E8F0`, amber `#6B4E16`/`#FDF0D5`, rose `#6E2E43`/`#FCE4EA`. Text is `#EEF2FF` on dark and `#0F1426` on light. These are the only hex values allowed outside `globals.css`.
- A hidden name (public) shows a neutral `Box` glyph in `muted`, not initials.
- `alt`: the project name, or `""` when the name is rendered right next to it (decorative).

### 7.6 StatCard

- Label (`caption`, `muted`), value (`stat-xl` mono), and an optional delta or sub-caption.
- An optional icon in the top-right at 16 px, `subtle`.
- Public examples:
  - `Projects 12`
  - `Operational 9/10` (with a success dot)
  - `Technologies 18`
  - `Last commit 2h ago`
- Admin examples: `Operational 8`, `Degraded 1`, `Down 1`, `Not monitored 2`. Each is clickable and filters the grid.
- **Compact facts (Project Details "Now" row):** a 14 px `subtle` icon before the label (`Clock` Last check, `Gauge` Response, `Hash` HTTP status, `Timer` Next check).
  - Response carries a **sparkline** on the right: the last 30 checks, 1.5 px `chart-line`, no axes, broken at failed checks, decorative (`aria-hidden`).
  - HTTP status is an `HttpStatusBadge`: icon + code + class label + color (2xx `CircleCheck` OK `success`, 3xx `ArrowRightLeft` Redirect `info`, 4xx/5xx `CircleX` Client/Server error `danger`).
  - Next check counts down every second ("in 42 s") with a 2 px progress track (`primary` 70%) along the card's bottom edge (`role="progressbar"`). The per-second clock runs only in this card.

### 7.7 UptimeBar

- A row of segments with a 2 px gap and 2 px radius each. Height is 28 px (details), 20 px (cards) or 6 px (mini).
- Segment states map to the `bar-*` tokens in §3.3. **Non-color cues:**
  - `no_data` uses a 45° hatch pattern (SVG `pattern` or CSS `repeating-linear-gradient`)
  - `offline` uses a dotted outline
  - `down` segments are full height while the others are 85% (details size only)
- Interaction: hover or focus on a segment shows a tooltip with:
  - the range (`Dec 23, 14:00–14:30`)
  - the state label
  - `Uptime 98.2%`
  - `Down 3m`
  - `Coverage 100%`
- Keyboard:
  - the bar is one focusable `role="img"` with `aria-label` "30-day uptime 99.95%, 1 outage"
  - an adjacent "View details" disclosure reveals an accessible list of segments that are not `up`
- Header: range tabs (`24h · 7d · 30d`), the uptime % (mono, `stat`), and a coverage chip when coverage is below 90% ("Coverage 84%", `warning`).
- Legend, under the details bar only: small swatches with labels, listing **only the states present in the bar** (Operational, Degraded, Down, No data, Paused, Monitor offline, Not monitored yet).

### 7.8 ResponseTimeChart

See §8.

### 7.9 RelativeTime

- Renders `<time dateTime="ISO" title="Dec 23, 2026, 14:05:12 CET">2 hours ago</time>`.
- It updates every 60 s through one shared ticker, not a timer per instance.
- Uses `Intl.RelativeTimeFormat('en', { numeric: 'auto' })`. Under 45 s, it shows "just now".
- Future timestamps (clock skew) are clamped to "just now".

### 7.10 StaleNotice

An inline banner (`warning-subtle` bg, `TriangleAlert` icon, `body-sm`).

- Example: "GitHub data last updated 3 hours ago. Last sync failed: rate limited. [Retry]"
- Variant for monitor freshness: "Monitoring paused for 4 min — checks are overdue." It has a `danger` tone when the gap exceeds 5 min.

### 7.11 Buttons and inputs

| Variant | Style |
|---|---|
| Primary | `primary` fill, `primary-foreground` text, `radius-md`, height 36 (sm 32, lg 44) |
| Secondary | `surface-raised` fill, `border-strong` border |
| Accent | `primary-subtle` fill, `primary` text, `primary` 40% border. A page's main action when the global Primary button is already on screen (e.g. "Check now") |
| Ghost | transparent, hover `surface-raised` |
| Destructive | `danger` text on `danger-subtle`. Confirmation goes through AlertDialog. |
| Link | `primary` text, underline on hover. External links end in `↗` |

- Inputs: height 40, `surface-raised` fill, `border-strong`, `radius-sm`, focus ring.
- Labels sit above fields (`caption` 500). Help text goes below in `muted`. Errors go below in `danger` with an `AlertCircle` icon.
- **Focus ring:** 2 px `ring` with a 2 px offset in `background` color, visible on every interactive element (`:focus-visible`).

### 7.12 Tables (admin)

- shadcn Table on `surface`. The header row uses the `caption` font in `muted` with a sticky header. Rows are 52 px tall, separated by 1 px `border`, and hover to `surface-raised`.
- Numeric columns are right-aligned and mono.
- Columns:
  - Project (logo 24 + name + slug in `subtle` mono)
  - Status
  - Stage
  - Visibility
  - Response
  - Uptime 7d
  - Last commit
  - Last check
  - Actions
- On `md` and below, collapse to Project, Status and Actions. Other columns are reachable in the row's expanded detail (a chevron button in Actions), which also holds the "Quick edit" button. Below `sm`, the status badge moves under the project name (in place of the slug) so the name keeps its room.

### 7.13 Feedback

- Toasts use Sonner, bottom-right (bottom-centre on mobile), and auto-dismiss after 4 s. Example: "Check completed · 312 ms · Operational".
- Dialogs: AlertDialog for destructive actions. Deleting a project requires typing its name.

---

## 8. Charts and data visualisation

All charts use **Recharts**, styled with the tokens in §3.3. The look is minimal and precise.

### 8.1 ResponseTimeChart

- **Type:** an area/line chart. The average line is 1.5 px `chart-line`, with no dots except an active dot on hover. A min–max band uses `chart-band` (admin only; public shows only the average line).
- **Area:** a flat `chart-area` fill under the average line (no gradient).
- **Y scale:** from the data, `[0, max × 1.2]`, never stretched by the threshold.
- **Threshold:** a dashed horizontal line (`chart-threshold`, 1 px, dash 4 4) at `degraded_threshold_ms`, labelled at the right edge "Degraded > 1.50 s" in `caption` (admin only). It is drawn only when the data comes close (max × 1.5 ≥ threshold). Otherwise an off-scale marker "Degraded > 1.50 s ↑" sits in the top-right corner in `chart-threshold` mono, so a fast site keeps a readable chart.
- **Axes:**
  - X: 4–6 ticks (`HH:mm` for 24h, `EEE` for 7d, `MMM d` for 30d)
  - Y: 3–4 ticks with an `ms` suffix
  - both in `chart-axis` `mono-sm`; the Y axis is 64 px wide so `800 ms` never wraps
  - no axis lines; grid lines are horizontal only, in `chart-grid`
- **Gaps:** buckets without data are `null`, and the line breaks there (`connectNulls={false}`). Never interpolate across gaps.
- **Down overlay:** buckets that contain confirmed downtime get a `danger` 8%-alpha vertical band behind the line.
- **Tooltip:** a `surface-raised` card containing:
  - the time range
  - Avg, Min, Max and p95 in mono
  - failed checks count (admin)
- **Header:** title "HTTP response time", range tabs, and summary chips: `Last 312 ms`, `Avg 284 ms`, `Min 190 ms`, `Max 1.2 s`.
- **Height:** 240 px (details), 160 px (mobile).
- **Caption** (always visible under the title, `muted`, `body-sm`): "Time until the server's first response headers, measured from our server. It doesn't include page load or rendering time."
- Animation is off (`isAnimationActive={false}`). Data refreshes shouldn't animate.
- **Range switch:** the previous range stays on screen at 50% opacity (150 ms fade) while the next one loads, instead of a skeleton. Same-range refreshes don't fade.

### 8.2 Number formatting in charts and stats

| Value | Format |
|---|---|
| < 1000 ms | `412 ms` |
| ≥ 1000 ms | `1.24 s` |
| Uptime | 2 decimals (`99.95%`). Exactly `100%` without decimals. `null` → `No data` |
| Coverage | 0 decimals (`Coverage 97%`) |

---

## 9. Loading, empty, error and stale states

Every data region implements all four states.

| State | Pattern |
|---|---|
| **Loading** | shadcn Skeleton blocks shaped like the final content (card skeletons in the grid, a bar skeleton for the uptime bar). No spinners for page loads. A spinner is used only inside buttons for in-progress actions ("Checking…"). Skeletons appear after 150 ms to avoid flicker. |
| **Empty** | Centred within the region: a 32 px Lucide icon in `subtle`, a one-line title, a one-line hint, and an optional primary action. Examples: <br>• Admin with no projects: "No projects yet", "Add a website, a GitHub repository, or both.", [New project] <br>• Public with no public projects: "Nothing to show yet", "Projects will appear here soon." <br>• Incidents: "No incidents", "Everything has been running smoothly." |
| **Error** | Inline in the region: `danger` icon, the message "Couldn't load uptime data.", and a [Retry] button. No stack traces. Global network failure shows a top banner: "You're offline or the server is unreachable." |
| **Stale** | `StaleNotice` (§7.10) whenever the last GitHub sync failed (on the details page and in the editor; cards show the one-line "GitHub sync failed · <reason>" instead), and for monitor freshness over 90 s. |

---

## 10. Views

The wireframes show structure, not exact pixels. All views are responsive (§13).

### 10.1 Public Dashboard (`/`)

```
┌───────────────────────────────────────────────────────────────────────────┐
│ Igor Józefowicz            │ Monitor                       [◐]   Sign in │  ← header, 64px, border-bottom
│ Software Engineer · Web & AI                                              │
├───────────────────────────────────────────────────────────────────────────┤
│                                                                           │
│  01 — LIVE PORTFOLIO                                                      │  ← eyebrow
│  Always building.                                                         │  ← display
│  A live view of the things I'm making: what they're built with,           │  ← body, muted, max 60ch
│  where they are, and whether they're up right now.                        │
│                                                                           │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐                      │
│  │ Projects │ │Operational│ │  Stack   │ │Last commit│                     │  ← StatCards (bento, span 3)
│  │   12     │ │  9 / 10   │ │   18     │ │ 2h ago    │                     │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘                      │
│                                                                           │
│  02 — PROJECTS                                                            │
│  [All] [Production] [Beta] [MVP] [Development] [Idea] [Archived]  Tech ▾  │  ← filter chips + tech combobox
│                                                                           │
│  ┌──────────── featured (span 8) ───────────┐ ┌──── card (span 4) ────┐   │
│  │ logo  Name                ● Operational │ │ logo Name   ● Degraded │   │
│  │ description (longer)                     │ │ description            │   │
│  │ stack                                    │ │ stack                  │   │
│  │ 99.98% · 30d ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │ │ Last commit 3d ago     │   │
│  └──────────────────────────────────────────┘ └────────────────────────┘   │
│  ┌──── card ────┐ ┌──── card ────┐ ┌──── card ────┐                        │
│  └──────────────┘ └──────────────┘ └──────────────┘                        │
│                                                                           │
├───────────────────────────────────────────────────────────────────────────┤
│ Designed & developed by Igor Józefowicz · igorjoz.com ↗      [GH] [in]   │  ← footer, muted
└───────────────────────────────────────────────────────────────────────────┘
```

- **Header:** the wordmark (Geist 600, 16 px) with the subline in `caption` `muted`. "Monitor" sits after a 1 px vertical divider. On the right are the ThemeToggle and a **discreet** "Sign in" link (`muted`, `body-sm`, no button styling). On mobile, the subline hides and "Sign in" becomes a `LogIn` icon button with an aria-label.
- **Hero:** left-aligned, not centred. It uses a subtle radial `primary` wash at 4–6% opacity behind the top-left (optional, the only gradient allowed). Hero copy is fixed: "Always building." plus the sentence above. The copy could become editable in a future version, which isn't in the MVP.
- **Stats strip:** 4 StatCards, built from `/api/public/stats`. A stat whose data isn't exposed is **omitted**, and the remaining cards widen to fill the row.
- **Filters:**
  - Stage chips, a single-select toggle group showing only stages present in the data.
  - A technology multi-select combobox with Simple Icons in the options.
  - Filter state lives in the URL (`?stage=production&tech=react,typescript`).
  - The result count appears as `muted` text ("8 projects"). A "Clear filters" link appears when filters are active.
- **Grid:**
  - Ordered by `sort_order`, with the featured card first (§6.4).
  - Filtering re-flows the grid with no animation beyond a 150 ms opacity fade.
- **Implementation notes (M10):**
  - The footer carries the credit and the `igorjoz.com ↗` link; the GitHub/LinkedIn icons are left out until the profile URLs are confirmed.
  - The featured card also shows the last commit message (when exposed); other cards show it only on the project page.
  - A stat card's value for "Last commit" uses a smaller size (`text-xl`/`2xl`) so the relative time fits.
  - The filter row is a horizontal scroll row on all widths below `sm`; the tech filter is a popover with a checklist.
- **Public Project page (`/p/:slug`):**
  - Back link "← All projects".
  - A large header: logo 72, name `h1`, stage, status, description and stack (full list).
  - External links: `Visit app ↗`, `Repository ↗`.
  - If exposed: the uptime card (range tabs, %, bar, legend), the response-time chart (average line only, with caption) and the last-commit card ("Last commit 2 hours ago", plus the message if exposed).
  - No incidents list is shown publicly.

### 10.2 Login (`/login`)

```
┌───────────────────────────────────────────┐
│                                           │
│            Igor Józefowicz · Monitor       │
│                                           │
│          ┌───────────────────────┐         │
│          │ Sign in               │  h2     │
│          │ Admin access only.    │  muted  │
│          │                       │         │
│          │ Username [__________] │         │
│          │ Password [__________] │         │
│          │                       │         │
│          │ [      Sign in      ] │ primary │
│          └───────────────────────┘         │
│               ← Back to projects           │
└───────────────────────────────────────────┘
```

- A centred 380 px card on `background`. There is no illustration, and the theme toggle sits in the top-right.
- Errors appear inline above the button: "Incorrect username or password." For a 429 the message is "Too many attempts. Try again in 12 minutes."
- Autofocus is on username, and Enter submits. The button shows "Signing in…" with a spinner. Password managers must work (`autocomplete="username"` and `"current-password"`).

### 10.3 Admin Dashboard (`/admin`)

```
┌────────────┬──────────────────────────────────────────────────────────────┐
│ ◆ Monitor  │ Dashboard                       Last check 12 s ago ● [◐] [IJ]│
│            ├──────────────────────────────────────────────────────────────┤
│ Dashboard  │ [!] GitHub token expires in 9 days.                    (banner)│
│ Incidents 1│ ┌Operational┐ ┌Degraded┐ ┌ Down ┐ ┌Not monitored┐               │
│ Technologies│ │    8     │ │   1    │ │  1   │ │      2      │               │
│ System     │ └──────────┘ └────────┘ └──────┘ └─────────────┘               │
│            │ ┌ Active incidents (span 8) ─────────┐ ┌ Recent activity (4) ┐ │
│            │ │ ● Down  Pocket Ledger  HTTP 503    │ │ globemory  2h ago   │ │
│            │ │         since 14:02 · 12m          │ │ "Fix sync…"         │ │
│            │ └────────────────────────────────────┘ └─────────────────────┘ │
│            │ Projects                                                      │
│            │ [🔍 Search…] [Stage ▾][Status ▾][Visibility ▾][Tech ▾] Sort ▾ │
│            │                                      [▦ Grid|☰ Table] [+ New] │
│            │ ┌card┐ ┌card┐ ┌card┐ ┌card┐                                   │
│            │ └────┘ └────┘ └────┘ └────┘                                   │
└────────────┴──────────────────────────────────────────────────────────────┘
```

- **Sidebar:** the product mark (a small indigo `Activity` glyph plus "Monitor") and the nav items with active state (`primary-subtle` bg, `primary` text). Incidents shows a count badge when any are active. At the bottom: "View public site ↗".
- **Topbar:** the page title, a **monitor freshness** indicator ("Last check 12 s ago" plus a `success` dot; past 90 s the dot becomes a `TriangleAlert` in `warning`, past 5 min in `danger`, with the text in the same color; it links to System and is hidden below `sm`), the ThemeToggle, and the user menu (Change password, Sign out).
- **Banners:** at most 2, stacked, and dismissible per session (`sessionStorage['pm-dismissed-banners']`). They cover GitHub token problems, SMTP not configured and a stale monitor (or disabled jobs). `danger` banners come first.
- **Summary stats:** clickable, each applying a status filter (clicking the active one clears it). "Not monitored" counts projects without a URL **and** paused ones (filter `status=not_monitored,paused`); its sub-line lists paused and pending counts.
- **Active incidents panel:** a list showing project, cause, start time, live duration and notification status. With none, it shows the single line "No active incidents" with a `CircleCheck` icon in `success`.
- **Recent activity:** the last 5 commits across projects (logo 24, project, message one-line, relative time).
- **Toolbar:** two rows.
  - Row 1: search (name, slug or repo; debounced 200 ms), then the sort select ("Sort: Default", Name, Status, Last commit, Uptime 30d, Created; orders in ROADMAP §5.4) and the grid/table toggle, persisted in `localStorage['pm-dashboard-view']`.
  - Row 2: filters (popover multi-selects for Stage, Status, Visibility and Tech; the trigger shows the selected count and a `primary` border), "Clear filters" when any is set, and the "Archived" switch on the right.
  - The primary "New project" button lives in the topbar.
  - Filters, search, sort and the archived switch are reflected in the URL (`?q=&stage=&status=&visibility=&tech=&sort=&archived=1`) and sent to the server, which filters and sorts. While a new list loads, the current one stays on screen at reduced opacity.
- **Quick edit popover** (the `SlidersHorizontal` button on the card and the table row): a stage select, a "Public" switch, a "Monitoring" switch (pause/resume; disabled with a hint when there is no URL or the project is archived), and "Open full editor →". Each change saves immediately and shows a toast.

### 10.4 Project Details (`/admin/projects/:id`)

```
← Projects
┌─────────────────────────────────────────────────────────────────────────────┐
│ [LOGO 72]  Globemory                       [Check now] [Sync] [Edit] [⋯]    │
│            Interactive world-map journal…                                   │
│            Production · ● Operational · 🌐 Public  · globemory.app ↗ · repo ↗│
│            [React] [TypeScript] [PostgreSQL] [Docker]                       │
└─────────────────────────────────────────────────────────────────────────────┘
┌ Uptime (span 8) ──────────────────────────────┐ ┌ Now (span 4) ────────────┐
│ 24h 99.99% · 7d 99.95% · 30d 99.91%  [24h|7d|30d] │ Last check  34 s ago     │
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮ │ │ Response    312 ms       │
│ legend                         Coverage 100%   │ │ HTTP        200          │
└────────────────────────────────────────────────┘ │ Next check  in 26 s      │
┌ HTTP response time (span 12) ─────────────────────────────────────────────┐
│ caption · Last 312 · Avg 284 · Min 190 · Max 1.2 s        [24h|7d|30d]      │
│ chart with threshold line                                                  │
└────────────────────────────────────────────────────────────────────────────┘
┌ Incidents (span 8) ───────────────────────────┐ ┌ GitHub (span 4) ──────────┐
│ Dec 21 14:02 → 14:14 · 12m · HTTP 503 · ✉ sent │ │ Last commit 2 hours ago  │
│ …                                  View all → │ │ "Fix offline sync race"  │
└────────────────────────────────────────────────┘ │ a1b2c3d · igorjoz · main │
┌ Monitoring settings (span 6) ┐ ┌ Public visibility (span 6) ────────────────┐ │
│ Interval 60 s · Timeout 10 s │ │ Public · 9 of 12 fields shown  [Edit]       │ │
│ Degraded > 1500 ms · Confirm 2│ │ [ public card preview ]                    │ │
└──────────────────────────────┘ └─────────────────────────────────────────────┘
```

- "Check now" shows inline progress, then a toast with the result. "Sync" works the same way.
- The **GitHub panel** shows the SHA (7 characters, mono, linked ↗), the author, the branch and "Synced 4 min ago", plus a StaleNotice on error. It never says "deployed".
- The **Incidents list** item shows start → end (or "ongoing" with a live duration in `danger`), the duration, the cause label (§14.3) and notification icons (✉ sent, ✉✕ failed with Retry).
- The **⋯ menu** has Pause/Resume monitoring, View public page ↗ (only if public, from M10) and Delete (destructive, opens the type-to-confirm AlertDialog).
- **Actions:** "Check now" uses the `accent` button (the global "New project" is the page's only `primary`), then Edit (secondary), then the ⋯ icon button.
- **Header:** a card (`surface`, `border`, `radius-xl`) as in the sketch above, so the status wash (§1 rule 6) has intentional edges. The StatusBadge gets a leading live dot (pulsing only when `down`).
- **Uptime header:** the selected range's figure in `stat`, followed by the other two ranges in mono `caption` ("7d 99.98% · 30d 99.95%"). All three ranges are fetched.
- **Navigation:** on `sm`+ the top bar shows breadcrumbs (Dashboard › Project › Edit) and the in-page "← Dashboard" link is shown only below `sm`. The sidebar keeps Dashboard highlighted on every `/admin/projects/*` page.

### 10.5 Project Editor (`/admin/projects/new`, `/:id/edit`)

```
← Globemory                                                 [Cancel] [Save]
┌ Sections (lg: left column, 2/3) ───────────────────┐ ┌ Preview (sticky, 1/3) ┐
│ 01 Basics                                           │ │ Public card preview   │
│   Display name   [Globemory            ]            │ │ ┌───────────────────┐ │
│                  GitHub: globemory-web-app · Reset   │ │ │  live card        │ │
│   Description    [....................]             │ │ └───────────────────┘ │
│                  Using GitHub description · Override │ │ ⚠ The repository    │ │
│   Public slug    monitor.igorjoz.com/p/[globemory]   │ │   name will be shown │ │
│   App URL        [https://globemory.app]             │ │   publicly.          │ │
│ 02 GitHub        repo picker · branch (default: main)│ │ Private · not visible│ │
│ 03 Logo          [logo] Auto ▾ · Upload · Re-fetch   │ └───────────────────────┘
│ 04 Stack         tech multi-select (ordered chips)   │
│ 05 Stage         segmented: Idea … Archived           │
│ 06 Monitoring    Enabled ◉ · interval · timeout ·    │
│                  degraded threshold · confirmations  │
│ 07 Visibility    Public ◉                            │
│                  ☑ Logo ☑ Name ☑ Description …       │
└──────────────────────────────────────────────────────┘
```

- Sections are separate cards with mono numbered eyebrows (`01 Basics`). On `lg`, an anchor nav sits at the top of the left column.
- **Name and description fields:**
  - With no override, the placeholder shows the GitHub value, and a hint reads "Using GitHub name".
  - Typing creates an override, and a "Reset to GitHub value" link appears.
  - Both values are always visible, so nothing is ambiguous.
- **GitHub section:**
  - a searchable combobox of accessible repos (lock icon for private ones)
  - an "Enter manually" toggle with a single `owner/repo` or URL field
  - a branch input with the placeholder "Default branch (main)"
  - a sync status line
- **Logo section:**
  - a current-logo preview at 72 and 32 px
  - a mode select (Auto, Upload, Favicon, Initials), an Upload button (drag & drop area, "PNG, JPG, WebP, GIF or SVG · max 1 MB"), Re-fetch favicon, and Remove
  - the select offers Upload and Favicon only when that file exists; a caption says what is shown ("Showing: Favicon")
  - logo actions apply immediately (caption "Logo changes are saved immediately."), not on Save
  - on a new project the section only explains that the favicon is fetched automatically and a logo can be uploaded after creation
- **Monitoring section:**
  - numeric inputs with units (`s`, `ms`) and help text
  - "Confirm down after N consecutive failures (re-check after 20 s)"
  - the disabled state when there's no URL: "Add an app URL to enable monitoring."
- **Visibility section:**
  - The "Public" master switch. While off, the flags are shown disabled with the note "Private projects are never shown publicly."
  - Flag checkboxes grouped as **Identity** (logo, name, description, app URL), **Project** (stack, stage), **Monitoring** (status, uptime history, response time) and **GitHub** (last commit time, last commit message, repository link).
  - Private-repo rules (ROADMAP §7.3): "Repository link" is disabled with the hint "Repository is private". "Last commit message" shows a `warning` hint when enabled.
- **Preview:**
  - sticky on `lg`
  - below `lg`, it sits after the sections (inline, not a bottom sheet, in the MVP)
  - it renders the same `PublicProjectCard` component as the public page, from the server-built DTO
  - on a new project, the preview and the Visibility section only explain that projects start private
  - updates as the form changes (debounced 300 ms) through `POST …/public-preview`
  - warnings are listed under the card
- **Save:**
  - the primary button is disabled until the form is dirty
  - **unsaved-changes guard** on navigation
  - field errors are inline, with a summary at the top for server errors
- **Create flow:** the same page with an empty form. Basics and GitHub are first. After save, it redirects to the details page and shows a "Project created" toast.

### 10.6 Incidents (`/admin/incidents`)

- Tabs: **Active (n)** and **Resolved**, plus a project filter.
- Table columns:
  - Project (logo + name)
  - Status (`Ongoing` badge in `danger` or `Resolved` in `muted`)
  - Cause (`HTTP 503` / `Timeout` / `TLS certificate expired` …)
  - Started
  - Resolved
  - Duration (mono; live for ongoing)
  - Notifications (two small icons: down and recovered, each sent ✔, pending ◷, failed ✕ with a Retry action, skipped –, or cancelled ⦸, each with a tooltip)
- A row click expands it to show confirmed-at, failed check count, last error and "Monitor was offline during part of this incident" when relevant.
- Mobile: a card list instead of the table.

### 10.7 Technologies and System (admin, simple)

- **Technologies:** a table of icon, name, slug, used by (n) and actions. "Add technology" opens a dialog that searches Simple Icons, with a live icon preview, or creates a custom technology with no icon.
- **System:** cards for Monitor (last tick, flagged "stale" with an icon after 90 s; tick lag; checks per minute; checks in flight; jobs enabled; external heartbeat), Email (configured, "Send test email"), GitHub token (valid, login, expiry, rate limit; a "not configured" card without a token), Database (size, WAL size, rows), the Jobs table and Monitor offline periods (list). All values are mono.

---

## 11. Motion

- Durations are **150 ms** for hover and color changes and **200 ms** for popovers, dialogs and sheets. Easing is `cubic-bezier(0.2, 0, 0, 1)`.
- Allowed: opacity/scale-in for overlays (scale 0.98 → 1), the skeleton shimmer (subtle), the `down` dot pulse, and a 150 ms opacity fade on a chart while a new range loads (§8.1).
- Not allowed: entrance animations on page load, parallax, animated counters, chart animations, hover lifts or translations, and looping decoration.
- `prefers-reduced-motion: reduce` disables the pulse and shimmer and makes every transition instant.

---

## 12. Accessibility

Target: **WCAG 2.2 AA**.

- **Contrast:** use the tokens verified in §3.2. `subtle` is never used for essential small text.
- **Status:** icon, label and color (§7.1). The uptime bar uses patterns (§7.7). Verify by viewing the UI in grayscale during M13.
- **Keyboard:**
  - Every action is reachable.
  - Visible focus rings (§7.11).
  - A "Skip to content" link appears first in both layouts.
  - Escape closes overlays, and focus returns to the trigger.
  - The roving tabindex comes from Radix for menus and tabs.
- **Semantics:**
  - landmarks (`header`, `nav`, `main`, `footer`), one `h1` per page, ordered headings
  - tables use `<th scope>`
  - icon-only buttons have `aria-label` and a tooltip
- **Live regions:** a manual check result is announced (`aria-live="polite"`), and so is a status change in the details header. Polling updates elsewhere are **not** announced, to avoid noise.
- **Forms:** labels are associated, errors are linked through `aria-describedby`, and the first invalid field gets focus on submit.
- **Charts:** each chart has a text summary for screen readers (`aria-label` / visually hidden `<p>`), e.g. "Average response time over 24 hours: 284 ms, max 1.2 s."
- **Touch targets:** at least 40×40 px on mobile (icon buttons get padding).
- **Zoom:** layouts work at 200% zoom and at a 320 px width without horizontal scroll.

---

## 13. Responsive behaviour

| Breakpoint | Width | Behaviour |
|---|---|---|
| base | < 640 | Single column. Page padding 16. Public hero `display` 40 px. Stat cards in a 2×2 grid. Filters become a horizontal scroll row of chips plus a "Tech" button opening a sheet. The admin sidebar becomes a top bar with a menu sheet. Tables become card lists. The editor preview is a bottom sheet. Uptime bars on details show 24h with 48 thinner segments; the others still fit by using 1 px gaps. |
| sm | ≥ 640 | 2-column stat grid, wider cards. |
| md | ≥ 768 | 6-column bento. 2 project cards per row. |
| lg | ≥ 1024 | 12-column bento. Admin sidebar visible. Editor gets its two-column layout with the sticky preview. |
| xl | ≥ 1280 | 4 admin cards per row. Public stays 3 per row (portfolio needs room). |

Test at 360, 768, 1024 and 1440 px.

---

## 14. Copy and formatting

### 14.1 Voice

The voice is short, declarative and concrete, like igorjoz.com. Use sentence case everywhere: "New project", not "New Project". Don't use exclamation marks or jargon in public copy.

| Use | Avoid |
|---|---|
| "Always building." | "Welcome to my amazing dashboard!" |
| "Last commit 2 hours ago" | "Deployed 2 hours ago" (commits aren't deployments) |
| "HTTP response time" | "Load time", "Page speed" |
| "No data" | "100%" when nothing was measured |
| "Couldn't reach the server." | "Error 0x… ECONNREFUSED" (public) |

### 14.2 Formats

| Value | Format | Example |
|---|---|---|
| Relative time | `Intl.RelativeTimeFormat` | `just now`, `5 minutes ago`, `yesterday`, `3 days ago` |
| Absolute date-time | `Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })`, local TZ | `Dec 23, 2026, 2:05 PM` |
| Table timestamps | mono `MMM d, HH:mm` | `Dec 23, 14:05` |
| Duration | largest two units | `45s`, `12m 40s`, `3h 5m`, `2d 4h` |
| Response time | §8.2 | `412 ms`, `1.24 s` |
| Uptime | §8.2 | `99.95%`, `100%`, `No data` |
| SHA | first 7 characters, mono | `a1b2c3d` |
| URL in cards | hostname only, without `www.` | `globemory.app ↗` |

### 14.3 Error-kind labels (admin)

| error_kind | Label |
|---|---|
| timeout | Timeout |
| dns | DNS lookup failed |
| tls | TLS/SSL error (subtype in detail, e.g. "certificate expired") |
| connection_refused | Connection refused |
| connection_reset | Connection reset |
| host_unreachable | Host unreachable |
| http_status | HTTP {code} |
| too_many_redirects | Too many redirects |
| invalid_redirect | Invalid redirect |
| blocked_target | Blocked: non-public address |
| invalid_url | Invalid URL |
| unknown | Unknown error |

### 14.4 Fixed strings

- Hero eyebrow: `01 — LIVE PORTFOLIO`. Projects eyebrow: `02 — PROJECTS`.
- Hero title: "Always building."
- Hero text: "A live view of the things I'm making: what they're built with, where they are, and whether they're up right now."
- Footer: "Designed & developed by Igor Józefowicz", then `igorjoz.com ↗`.
- Response-time caption: see §8.1.
- `<title>`:
  - public: "Igor Józefowicz — Projects"
  - project: "{Name} — Igor Józefowicz"
  - admin: "{Page} · Monitor"
- Meta description: "Live portfolio of Igor Józefowicz's software projects — status, stack and activity."
- Favicon: a simple indigo glyph (SVG plus a 32 px PNG), self-hosted. The same pulse glyph is the `BrandMark` before the wordmark in the admin chrome, drawn with tokens (`surface-raised`, `border`, `primary`).

---

## 15. Icon mapping

All icons come from Lucide, at 16 px by default (14 in badges, 20 in nav). The stroke is 1.75.

| Concept | Icon |
|---|---|
| Dashboard | `LayoutGrid` |
| Incidents | `Siren` |
| Technologies | `Layers` |
| System | `Server` |
| New project | `Plus` |
| Check now | `RefreshCw` (spins while running, but not under reduced motion) |
| Sync GitHub | `GitBranch` |
| Edit | `Pencil` |
| Delete | `Trash2` |
| Pause / Resume | `Pause` / `Play` |
| Public / Private | `Globe` / `Lock` |
| External link | `ArrowUpRight` |
| GitHub | Simple Icons `github` (monochrome) |
| Commit | `GitCommitHorizontal` |
| Email sent / failed | `MailCheck` / `MailX` |
| Response time | `Timer` |
| Uptime | `Activity` |
| Warning | `TriangleAlert` |
| Theme | `Sun` / `Moon` / `Monitor` |
| Search | `Search` |
| Filter | `ListFilter` |
| Grid / Table | `LayoutGrid` / `Rows3` |
| Sign in | `LogIn` |
| Statuses | §7.1 |
| Stages | §7.2 |

---

## 16. Implementation checklist

Use this list when reviewing any UI change:

- [ ] Uses only semantic tokens. No raw hex values outside `globals.css` and the initials palette.
- [ ] Looks correct in Dark **and** Light themes.
- [ ] Every status shows an icon and a label, not color alone.
- [ ] Technical values use Geist Mono with tabular numbers.
- [ ] Loading, empty, error and stale states are implemented.
- [ ] Works at 360 px, and keyboard-only operation works with visible focus.
- [ ] No heavy gradients, glows, glass effects or decorative animation. Reduced motion is respected.
- [ ] Copy follows §14: sentence case, "Last commit" (never "deployed"), "HTTP response time".
- [ ] Hidden public fields collapse cleanly, with no placeholders.
