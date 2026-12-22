# DESIGN.md — Chestlist Stitch Design System

Portable visual specification for Chestlist (`chestlist-v3`). Authoritative detailed spec lives in `docs/DESIGN_SYSTEM.md` and `docs/UX_FLOWS.md`.

## 1. Aesthetic Philosophy — Warm Matte Minimalism ("Anti-AI-Slop")

- **Direction:** Tactile, stationery-inspired warm matte minimalism using crisp rounded cards (`22px`), solid circular icon medallions (`32–44px`), `1px` hairline borders, high-contrast curated accent pairs, Fraunces serif titles and bold geometric `Poppins` text.
- **Forbidden Tells:** Never use neon purple/cyan/indigo gradients, glowing glassmorphic blobs, animated gradient borders, pure `#000000` dark surfaces, sparkle emojis (`✨`) on headings/buttons, nested card-in-card clutter, or Global Quick Capture (`Cmd+K`) bars.
- **Density Rule:** Generous card padding (`18–22px`), max 1 primary CTA per card, progressive disclosure on dense screens (`Energy & Cycle`, `Planner`, `Debt & Wallet`), and WCAG 2.1 AA contrast (`>= 4.5:1`) everywhere.

## 2. Color Tokens (4 Themes × Light & Warm Dark Mode)

Themes apply via `[data-theme="<slug>"]` on `<html>`; Warm Dark Mode adds `[data-mode="dark"]`. **Default:** `blush-espresso` (light). `sand-terracotta` is retired and shows as `blush-espresso` (`ADR-049`).

### Light Mode Palettes

| Token | `blush-espresso` *(Default)* | `pistachio-cream` | `honeybee-amber` | `sakura-blossom` | Usage |
|---|---|---|---|---|---|
| `--c-canvas` | `#F3EEED` | `#EEF4E6` | `#F5EEEB` | `#F5ECEF` | App canvas |
| `--c-card` | `#FAF7F6` | `#F6FBEE` | `#FAF6F4` | `#FBF8F9` | Primary card & sidebar surface |
| `--c-card-pure` | `#FDF7F6` | `#FAFEF5` | `#FFF8F6` | `#FFF8F8` | Elevated tiles, inputs, dialogs |
| `--c-soft` | `#EAE1DF` | `#E5EEDD` | `#EDE4DF` | `#F2E4E8` | Recessed rows, progress tracks, pills |
| `--c-primary` | `#4A322D` | `#6D8C54` | `#C26D1F` | `#C45B76` | Large fills, bars, medallions, swatches |
| `--c-primary-btn` | `#4A322D` | `#526E3C` | `#A15714` | `#A8445E` | WCAG AA (`>= 4.5:1`) white-on-primary button & small accent ink |
| `--c-primary-ink` | `= --c-primary-hover` | `= --c-primary-hover` | `= --c-primary-hover` | `= --c-primary-hover` | **Small accent text & links** (AA on canvas, card, soft, primary-soft) |
| `--c-primary-soft` | `#ECE2E0` | `#E3EED8` | `#F6E5D6` | `#F4DFE5` | Soft primary tint surfaces |
| `--c-secondary` | `#9E6363` | `#B1583D` | `#2B3A67` | `#4A6B53` | Positive/financial/sync contrasting accent |
| `--c-secondary-ink` | `#874F4F` | `#974830` | `= --c-secondary` | `= --c-secondary` | **Small positive/financial text** (AA on soft & secondary-soft) |
| `--c-secondary-soft` | `#F4E3E3` | `#F6E2DB` | `#E1E5F2` | `#E3EDE6` | Calm tinted secondary pills/cards |
| `--c-tertiary` | `#283C37` | `#2A3B1E` | `#2C221B` | `#332229` | Primary headings, body text & Inverted button fill |
| `--c-muted` | `#6B5B57` | `#5B6B4F` | `#6C5D52` | `#6E5962` | Secondary labels & metadata |
| `--c-alert` | `#A93434` | `#B13B2E` | `#B33329` | `#AE3544` | Over-limit (`>= 100%`), expenses, destructive actions |

### Warm Dark Mode Palettes (`[data-mode="dark"]` — Never Pure `#000000`)

| Token | `blush-espresso` | `pistachio-cream` | `honeybee-amber` | `sakura-blossom` |
|---|---|---|---|---|
| `--c-canvas` | `#1A1515` | `#151B14` | `#1B1612` | `#1C1418` |
| `--c-card` | `#241D1D` | `#1D251B` | `#251E19` | `#261C21` |
| `--c-card-pure` | `#2E2525` | `#253023` | `#2F2721` | `#31242B` |
| `--c-soft` | `#392F2F` | `#2F3C2C` | `#3B3129` | `#3D2E36` |
| `--c-primary` | `#DFABA9` | `#9CC27E` | `#EA9F52` | `#EA8AA3` |
| `--c-primary-btn` | `#8E524D` | `#55743E` | `#A65914` | `#AB445F` |
| `--c-secondary` | `#83B4A6` | `#E28A6D` | `#90A5E0` | `#87B995` |
| `--c-tertiary` | `#F3ECEA` | `#EEF5E8` | `#F7EFE8` | `#F7EDF1` |
| `--c-muted` | `#BFB0AC` | `#B2C2A8` | `#C4B5A7` | `#C4B0B9` |
| `--c-alert` | `#EE8080` | `#EE8477` | `#F08074` | `#F08290` |

*Component Rule:* Always reference `var(--c-*)` semantic variables (`--c-on-secondary` and `--c-on-tertiary` for foreground ink on filled buttons/medallions). For accent **text** use `--c-primary-ink` / `--c-secondary-ink`, never `--c-primary` or `--c-primary-btn` (Warm Dark: `--c-primary-ink = --c-primary`, `--c-secondary-ink = --c-secondary`, except pistachio `#E8967A`). White text on a user-picked colour goes through `inkSafeFill()` from `@chestlist/domain/colorContrast`. Never write raw hexes or `bg-white` / `text-slate-*` utilities in components.

## 3. Typography

- **Titles:** self-hosted `Fraunces` (`.font-display`) for page and card titles (`ADR-063`).
- **Everything else:** self-hosted `Poppins` (`500`, `600`, `700`, `800`) in all 4 themes. Her own words use `Patrick Hand` (`.font-hand`).
- **Hierarchy:**
  - `800` (ExtraBold, `-0.025em` to `-0.03em`): Wordmark, Hero KPIs (`30–34px`), Active Nav/Tabs.
  - `700` (Bold): Buttons, inactive tabs, badges, form labels.
  - `600` (SemiBold, `13.5–15px`, `line-height: 1.55–1.65`): Body copy, inputs, checklist items; Diary prose `15–16px`, `line-height: 1.8`.
- **Numbers:** Apply `.tabular-numbers` (`tabular-nums lining-nums`, `800`) to every `₱` currency amount, percentage, timer, streak, and sleep readout.

## 4. Spacing, Radii & Elevation

- **Grid:** `4px` base (`4, 8, 12, 16, 20, 24, 32, 48px`); main workspace max width `1240px`.
- **Radii:** Shell `28px` · Cards/Modals `22px` · Nested tiles/rows `14px` · Buttons/inputs `11px` · Medallions/bars/pills/mobile dock `9999px`.
- **Layering:** Matte elevation (`--c-canvas` → `--c-card` → `--c-card-pure`) + `1px solid var(--c-border)` + whisper-soft warm shadow (`0 2px 10px -4px var(--c-shadow)`).

## 5. Navigation & Component Primitives

- **8 Spaces (`ADR-064`):** `Overview`, `Planner` (`Today | Calendar | Habits | Goals | Meals`), `Energy & Cycle` (`Dashboard | Mood & Patterns | Trackers`), `Finances` (`Budget | Savings | Debt & Wallet | Cravings`), `Keepsakes` (`Diary 🔒 | Bookshelf | Achievements`), `Library`, `Learning`, `Bucket list`. The phone dock shows the first five.
- **Responsive Shell:** Desktop (`>= 1024px`) collapsible left sidebar (`236px` / `72px`) + horizontal sub-tabs; Tablet (`768–1023px`) collapsed icon sidebar; Mobile (`< 768px`) compact header + **Stitch Floating 5-Icon Capsule Dock** (zero "More" drawer, safe bottom padding on every scrollable view).
- **Shared Primitives (`src/components/ui/`):** `StitchButton` (`Primary`, `Secondary`, `Inverted`, `Outlined`), `StitchCard`, `StitchDialog` (Radix), `StitchAnimatedTabs` (Radix + `motion` v12; pass `panelId` and wrap the active content in `StitchTabPanel` so `aria-controls` always resolves), `StitchMedallion`, `StitchProgressTrack`.
- **Discrete Mode (`ADR-023`):** Masks monetary figures (`₱••••`) on `Overview`/`Finances` and replaces explicit cycle labels on `Overview` with `"Rest day · Gentle pace"`.
- **Motion & A11y:** Restrained spring (`cubic-bezier(0.22, 1.2, 0.36, 1)`) for gliding pills/rituals; snappy (`< 200ms`) for everyday entry; strict `prefers-reduced-motion` fallback; `>= 44×44px` touch targets; keyboard focus rings (`--ring-focus`).
