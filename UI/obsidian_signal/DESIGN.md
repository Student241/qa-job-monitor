---
name: Obsidian Signal
colors:
  surface: '#0b1326'
  surface-dim: '#0b1326'
  surface-bright: '#31394d'
  surface-container-lowest: '#060e20'
  surface-container-low: '#131b2e'
  surface-container: '#171f33'
  surface-container-high: '#222a3d'
  surface-container-highest: '#2d3449'
  on-surface: '#dae2fd'
  on-surface-variant: '#bdc8d1'
  inverse-surface: '#dae2fd'
  inverse-on-surface: '#283044'
  outline: '#87929a'
  outline-variant: '#3e484f'
  surface-tint: '#7bd0ff'
  primary: '#8ed5ff'
  on-primary: '#00354a'
  primary-container: '#38bdf8'
  on-primary-container: '#004965'
  inverse-primary: '#00668a'
  secondary: '#4edea3'
  on-secondary: '#003824'
  secondary-container: '#00a572'
  on-secondary-container: '#00311f'
  tertiary: '#ffc174'
  on-tertiary: '#472a00'
  tertiary-container: '#f59e0b'
  on-tertiary-container: '#613b00'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#c4e7ff'
  primary-fixed-dim: '#7bd0ff'
  on-primary-fixed: '#001e2c'
  on-primary-fixed-variant: '#004c69'
  secondary-fixed: '#6ffbbe'
  secondary-fixed-dim: '#4edea3'
  on-secondary-fixed: '#002113'
  on-secondary-fixed-variant: '#005236'
  tertiary-fixed: '#ffddb8'
  tertiary-fixed-dim: '#ffb95f'
  on-tertiary-fixed: '#2a1700'
  on-tertiary-fixed-variant: '#653e00'
  background: '#0b1326'
  on-background: '#dae2fd'
  surface-variant: '#2d3449'
typography:
  display-lg:
    fontFamily: Geist
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 38px
    letterSpacing: -0.03em
  headline-md:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.02em
  headline-sm:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  body-md:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  body-sm:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-code:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.02em
  label-tag:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
  stat-metric:
    fontFamily: JetBrains Mono
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.02em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 0.75rem
  margin: 1.25rem
  space-2xs: 0.125rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1.25rem
  space-xl: 1.75rem
  space-2xl: 2.5rem
---

## Brand & Style

The design system is crafted for high-frequency technical telemetry, job indexing, and candidate pipeline automation. Built specifically for elite engineers, QA practitioners, and technical talent acquisition operators, the tone balances tactical precision with executive calm. It evokes the feeling of an advanced developer console or financial terminal: dense with signal, stripped of superficial decoration, yet polished down to sub-pixel borders and deep slate glass surfaces.

The visual style is **Tactile Modern Glass & High-Density Dark Mode**. It pairs deep abyssal canvas tiers (`#0B0F17` down to `#06080D`) with translucent card matrices, laser-sharp 1px micro-borders (`rgba(255, 255, 255, 0.08)`), and hyper-functional status beacons. The user interface prioritizes extreme glanceability across thousands of rows and deeply nested tag clouds without cognitive fatigue.

## Colors

The palette leverages a deep slate-to-zinc spectral foundation designed for extended night shifts and high-contrast telemetry:

- **Primary (`#38BDF8` - Electric Cyan / Sky):** Governs primary interactions, active filter toggles, search highlights, key navigation targets, and focus rings.
- **Secondary (`#10B981` - High-Efficiency Emerald):** Indicates applied status, verified pipeline progression, affirmative checks, and real-time active crawler health.
- **Tertiary (`#F59E0B` - Precision Amber):** Reserved for deferred decisions, bookmarking ('Review Later'), and moderate threshold warnings.
- **Status Destructive (`#F43F5E` - Rose Red):** Used exclusively for negative filters, hard-rejected applications, keyword blacklists, and scrape failure alerts.
- **Neutrals & Surfaces:**
  - Base canvas: `#06080D`
  - Elevated panel/table base: `#0B0F17`
  - Subtle interactive surfaces: `#131B2E`
  - Hover highlights: `#1E293B`
  - Micro-borders: `rgba(148, 163, 184, 0.12)` on resting containers, stepping up to `rgba(56, 189, 248, 0.35)` on active selection.

## Typography

The typography pairs **Geist** for clean structural ergonomics with **JetBrains Mono** for machine values, dates, salary metrics, status metrics, and tech-stack tokens. 

Data density is prioritised: body levels sit cleanly around 12–13px with tight vertical leading to support fast scannability without text overlap. Metric counters and salary figures employ tabular figures (`tnum`) through JetBrains Mono to avoid horizontal jitter during data streaming or pagination. Headings utilize deliberate negative tracking for a sharp architectural finish.

## Layout & Spacing

The layout runs on a dense 4px base grid with a fluid 12-column terminal structure. Outer canvas margins default to `1.25rem` (20px), permitting the maximal screen area for dense data tables and telemetry dashboards.

- **Breakpoints:**
  - Mobile (<768px): Single-column view with horizontal sliding tag filters and card-based row transformations.
  - Tablet (768px - 1180px): 12-column layout with collapsing drawer controls and condensed table columns.
  - Desktop (>1180px): Full 12-column grid; pinned sticky filter bars; permanent telemetry header summary widgets with 12px cell gaps (`gutter: 0.75rem`).

## Elevation & Depth

Visual hierarchy is maintained through subtle luminance layering, glassmorphism, and low-contrast borders:

- **Level 0 (Canvas Base):** Solid deep-tint `#06080D`.
- **Level 1 (Card & Table Matrix):** Semi-opaque `#0C121E` at 85% opacity with backdrop blur `backdrop-filter: blur(12px)` and a hairline border of `rgba(255, 255, 255, 0.07)`.
- **Level 2 (Dropdowns, Tooltips, Overlays):** Surface `#141D30` with subtle diffused drop-shadow `0 8px 24px -4px rgba(0, 0, 0, 0.6)` and rim border `rgba(56, 189, 248, 0.2)`.
- **Interactive State Depth:** Hover states on rows and chips do not rely on aggressive elevation shadows; they instead step up panel background lightness by +4% and illuminate perimeter borders.

## Shapes

The interface embraces a disciplined, tight corner radius (Level 1: Soft). 
- Primary panels, cards, and data table wrappers use `6px` (`rounded-sm` to `rounded-md`).
- Form controls, search inputs, tags, and chips feature `4px` corner radii.
- Pill status indicators and metric micro-dots maintain smooth rounded pill shapes to sharply differentiate status tokens from interactive rectangular buttons and fields.

## Components

### Buttons
- **Primary Action (Scan / Sync):** Gradient background from `#0284C7` to `#0EA5E9`, text color `#FFFFFF`, border `1px solid rgba(255,255,255,0.15)`, inner glow `inset 0 1px 0 rgba(255,255,255,0.2)`. Height: 32px.
- **Secondary / Ghost (Filter / Cancel):** Transparent dark slate with border `1px solid rgba(148,163,184,0.16)`, text color `#94A3B8`, active hover `rgba(255,255,255,0.06)` with text brightening to `#F1F5F9`.

### Chips & Tags (Tech Stack / Keywords)
- **Positive Filter Chip:** Background `#0E2A3A`, border `1px solid rgba(56,189,248,0.3)`, text `#38BDF8`. Includes trailing dismiss cross `×`.
- **Negative / Exclusion Chip:** Background `#27141E`, border `1px solid rgba(244,63,94,0.3)`, text `#FB7185`.
- **Tech Stack Badge (Row level):** Minimalist mono tag, background `#111827`, border `1px solid rgba(255,255,255,0.08)`, text `#94A3B8`, font size 10.5px.

### Data Tables
- **Header:** Sticky `#0B0F17`, text in uppercase `10px` JetBrains Mono with `#64748B` color, sorted indicators in Electric Cyan.
- **Rows:** Alternating rows or pure dividers with `border-bottom: 1px solid rgba(255,255,255,0.04)`. Hover transitions row surface to `rgba(56, 189, 248, 0.03)`.
- **Status Action Cells:** Square icon buttons (`24x24px`) for Apply (Emerald Check), Later (Amber Star), and Dismiss (Rose Cross) with instant feedback states.

### Form Inputs & Search Fields
- Dark input cavity `#070B12` with crisp interior recess border `1px solid rgba(255, 255, 255, 0.08)`. Focus states trigger a 1px ring of `#38BDF8` with a 2px diffuse bloom `rgba(56, 189, 248, 0.25)`.
- Integrated search icon, keyboard shortcut badge (`Cmd+K` or `/`), and clear button.

### Accordion Panels (Profile Match & Scrape Settings)
- Segmented container with collapsible header featuring status badges, match count indicators, and chevron indicators. Expands to reveal multi-row tag clouds with categorized keyword sets (Requirements, Exclusions, Automation tooling).