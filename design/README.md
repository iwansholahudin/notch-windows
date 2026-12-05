# Notch Windows — compact UI design handoff

## Global shell

- Closed pill: 160 × 30 px, flush to the display top (inset 0). Upper corners are square/flush; only the two bottom corners are rounded (15 px). Show only the next prayer name and countdown, e.g. `Isya 00:59:28`; no dot or other status values.
- Open: 300 × 225 px (about one third the prior 520 × 390 px surface area; uniform scale ≈0.58), centered horizontally and attached to the display top (inset 0). Upper corners are square/flush; bottom corners radius 14 px. At narrow widths use viewport width minus 16 px, preserving aspect ratio until the minimum width of 260 px.
- Inner padding 8 px; panel radius 14 px; 1 px white/12% border; compact shadow 0 10px 32px #0008.
- Surface #111318 at 94%; primary #F6F7F8, secondary #A7ACB5, dividers #FFFFFF1A. Amber #D8B36A is reserved for prayer progress/selection. The note page remains grayscale.
- Type: Segoe UI Variable (fallback Segoe UI), tabular numerals. Minimum 10 px; metadata 10 px, body 11 px, panel heading 13 px, countdown 18 px.
- Four icon-only tabs, 26 px high, equal widths; tooltip and accessible name provide full tab labels. Selected tab gets subtle white/10% fill and 2 px amber underline. Focus ring #9CCBFF, 2 px. Keep minimum interactive targets 28 × 28 px; keyboard and screen-reader targets may have a larger invisible hit area.
- Expand/collapse: 180 ms ease-out / 140 ms ease-in, reduced-motion support. Hovering a tab icon immediately opens its corresponding panel; click or keyboard focus may pin it open. Do not steal focus merely by opening.

## Compact panel mockups

### Prayer

```text
┌──────────────────────────────┐
│ ◷   ▤   ♫   ✉                │  26 px icon tabs
│       04:32                  │  18 px countdown
│      to Maghrib              │  10 px
│       ╭──●────╮              │  curved time arc
│ Subuh Dzuhur Ashar Maghrib Isya │ full names
│ 5:01 11:48 15:12 17:43 19:02 │
└──────────────────────────────┘
            300 × 225 px
```

Use `kaaba-3d-bg.png` with `background-size: cover; background-position: 50% 50%`. Its 4:3 canvas matches the 300 × 225 panel, so cover introduces no crop. Add a 60% black/navy scrim (55–65% acceptable), strongest behind the countdown and lower labels. The chosen Ka'bah remains about 35–45% of the panel height after reduction, fully visible and legible; keep foreground details darkened enough for white labels.

Draw the timeline as an SVG quadratic arc about 224 × 38 px, centered below the countdown. Baseline 1.5 px white/40%; progress 2.5 px amber; marker 5 px with a 1 px dark outline. Use five compact ticks; show full names (Subuh, Dzuhur, Ashar, Maghrib, Isya) with times in a single row below. Keep label text at 10 px minimum and allow slight horizontal spacing reduction before truncating; the names must remain legible. Current-time marker interpolates between adjacent prayer times. Countdown is the primary detail. Optional Terbit belongs only as a dim tick when width allows. Do not make the arc so tall that the panel becomes mostly empty image.

### Notes

```text
┌──────────────────────────────┐
│ ◷   ▤   ♫   ✉                │
│ ┌──────────────────────────┐ │
│ │  09:15 Review project     │ │
│ │  Call the team            │ │
│ │  _______________________ │ │
│ │                          │ │
│ └──────────────────────────┘ │
│ + New note          Saved    │
└──────────────────────────────┘
```

Scrollable/editable note page. Pure grayscale: #FAFAFA page, #1D1D1D text, #D9D9D9 horizontal rules, #BDBDBD margin line. Set ruled-line pitch to 20 px (down from 28 px) with 10–11 px text and 4 px horizontal inset; this fits more lines while keeping handwriting-like rhythm. CSS: `repeating-linear-gradient(to bottom, #fafafa 0 19px, #d9d9d9 19px 20px)`. Save status and new-note control stay within the 225 px frame.

### Music

```text
┌──────────────────────────────┐
│ ◷   ▤   ♫   ✉                │
│ ┌────┐ Song title             │
│ │art │ Artist                 │
│ │64px│ Album                  │
│ └────┘                        │
│ ━━━━━●━━━━━━ 1:24 / 3:58     │
│       ◀    ▶/Ⅱ    ▶           │
└──────────────────────────────┘
```

Crisp cover 64 × 64 px, radius 8 px. Backdrop uses album art, cover-scaled with 14–20 px blur and 60% dark overlay; fallback gradient #25324A → #171923. Title 13 px, artist/album 10–11 px; truncate visibly with full accessible text. Controls 28 × 28 px with accessible names; scrubber at least 8 px high including hit area.

### Gmail

```text
┌──────────────────────────────┐
│ ◷   ▤   ♫   ✉ 3              │
│ 3 unread              ↻      │
│ Acme · Verification…   OTP    │
│ Maya · Updated schedule       │
│ Cloud · Receipt ready         │
│                              │
│ Open Gmail                    │
└──────────────────────────────┘
```

Scrollable compact list; show up to three rows at once, each at least 28 px visual height with larger accessible hit target. Count unread mail outside Spam and Trash. OTP/security-code messages are the explicit exception: count them even when Gmail places them in Spam or Junk, and mark them with an `OTP` badge. Never show the code itself. Keep signed-out, permission, offline, and refresh states explicit; stale data must not appear current.

## Design assets

- `kaaba-3d-bg.png`: selected original generated 2048 × 1536 (4:3) photorealistic CGI background, framed to show the whole Ka'bah and surrounding courtyard; exact 300 × 225 fit with centered cover and 60% scrim.
- `variasi/`: three original generated candidates and their 300 × 225 previews with a 60% dark scrim and sample prayer text; variation 1 is selected for its balance of Ka'bah visibility, surrounding Haram context, and text space.
- `kaaba-prayer-bg.png`: earlier background retained as a fallback.
- `kaaba-prayer-bg-source.png`: original 1024 × 1024 generator output.
- `paper-texture.svg`: tileable grayscale ruled-paper texture, 20 px pitch.
- `mockup.html`: static, network-free preview at compact panel dimensions.

## Implementation notes

Prayer times and Gmail/music details in the mockup are illustrative. Use the configured location, timezone, and calculation method for real prayer schedules; handle day rollover. Request minimum read-only Gmail scopes. Honor Windows DPI scaling, high contrast, keyboard navigation, screen readers, and reduced-motion settings.




