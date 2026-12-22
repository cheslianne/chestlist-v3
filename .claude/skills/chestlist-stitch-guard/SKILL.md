---
name: chestlist-stitch-guard
description: Enforces Chestlist's locked design system (4 themes in Light + Warm Dark Mode, Fraunces titles, Poppins text), shadcn/ui + Animate UI primitives, Discrete Mode masking, and Anti-AI-Slop rules. Use whenever building, auditing, or refactoring any Chestlist UI screen or component.
---

# Chestlist Stitch Design Guard

Chestlist's visual direction is **locked** (`ADR-016`, `ADR-025`, `ADR-049`, `ADR-063`, `ADR-064`). Always read `DESIGN.md` and `docs/DESIGN_SYSTEM.md` before changing any view or component. Never invent competing palettes, fonts, or navigation paradigms.

## Non-Negotiable Rules

1. **4 Themes × 2 Modes (Light + Warm Dark), Zero Hardcoded Colors**
   - `blush-espresso` (default), `pistachio-cream`, `honeybee-amber`, `sakura-blossom`. `sand-terracotta` is retired.
   - Always style via semantic CSS variables (`var(--c-canvas)`, `var(--c-card)`, `var(--c-card-pure)`, `var(--c-soft)`, `var(--c-primary)`, `var(--c-primary-btn)`, `var(--c-primary-soft)`, `var(--c-secondary)`, `var(--c-secondary-soft)`, `var(--c-on-secondary)`, `var(--c-tertiary)`, `var(--c-on-tertiary)`, `var(--c-muted)`, `var(--c-border)`, `var(--c-border-strong)`, `var(--c-alert)`, `var(--c-alert-soft)`).
   - **NEVER** introduce raw Tailwind grays/whites or hardcoded hexes (`bg-white`, `text-slate-900`, `bg-rose-50`, `#A84255`, pure `#000000`) in UI components—those break Warm Dark Mode and multi-theme parity.
   - Use `--c-primary-btn` (not raw `--c-primary`) for white-on-primary button labels and small accent text to preserve WCAG 2.1 AA (`>= 4.5:1`).

2. **Typography & Tabular Money Discipline**
   - Page and card titles: `Fraunces` (`.font-display`). Everything else: `Poppins` (`600` body, `700` buttons/labels/tabs, `800` wordmark/KPI figures). `Patrick Hand` (`.font-hand`) only for words the user wrote.
   - No all-caps labels.
   - Apply `.tabular-numbers` (`font-variant-numeric: tabular-nums lining-nums`) to every `₱` currency amount, percentage, streak, sleep duration, and timer readout.

3. **Navigation Architecture (Strict)**
   - Sidebar spaces are strictly these 8: `Overview`, `Planner`, `Energy & Cycle`, `Finances`, `Keepsakes`, `Library`, `Learning`, `Bucket list`. The phone dock keeps the first five (`DOCK_SPACES`).
   - Desktop: collapsible Left Vertical Sidebar + Horizontal Module Sub-Tabs.
   - Mobile (`< 768px`): Stitch Floating 5-Icon Capsule Dock with bottom safe-area clearance so no CTA or form input is obscured.
   - **NEVER** add Global Quick Capture (`Cmd+K`), a Mobile "More" overflow drawer, more sidebar spaces unless the user asks, or an Overview Focus Timer.

4. **Reuse Shared Primitives & Original Illustrations**
   - Build cards, dialogs, tabs, buttons, medallions, and progress bars from `src/components/ui/` (`StitchCard`, `StitchButton`, `StitchDialog`, `StitchAnimatedTabs`, `StitchMedallion`, `StitchProgressTrack`).
   - Keep Chestlist's original SVG language (`HabitTreeIllustration`, `ChestyIllustration`, `ChecklistMascot`, `ContainerIllustration`) styled with active `--c-*` tokens. Never import generic external illustration packs.

5. **Anti-"AI Slop" & Calm Density**
   - **NEVER** add neon purple/cyan gradients, glowing glassmorphic blobs, animated gradient borders, sparkle emojis (`✨`) on headings/buttons, or nested card-inside-card clutter.
   - Max **1 primary CTA** per card, crisp `1px solid var(--c-border)` hairlines, generous `18–22px` card padding, and progressive disclosure on heavy views (`EnergyCycleView`, `PlannerView`, `DebtView`).

6. **Discrete Mode & Accessibility Gate**
   - Any monetary summary on `Overview` or `Finances` MUST honor `Discrete Mode` (`₱••••`); explicit cycle phase text on `Overview` MUST mask to `"Rest day · Gentle pace"`.
   - Verify keyboard focus (`:focus-visible`), `44×44px` minimum mobile touch targets, `prefers-reduced-motion`, and Desktop (`1440px`) + Mobile (`390px`) layouts across both Light and Warm Dark modes before finishing.
