# Pairdraw brand

Mark "Node P": two nodes joined by an edge with an arrow form a P. The coral node is you, the indigo dot is the agent working on the same diagram.

## Colors and type

| Name | Hex | Use |
|---|---|---|
| Ink | `#12131F` | Mark and text on light backgrounds, dark tiles and banners |
| Paper | `#F7F6F2` | Mark and text on dark backgrounds, light grounds |
| You (coral) | `#FF6A3D` | Bottom node of the mark, the human. On coral, text is Ink |
| Agent (indigo) | `#4F46E5` | Agent dot on light. On dark use `#6D66F0` |

Wordmark: Bricolage Grotesque 700, lowercase, tracking -0.035em. Headlines: Bricolage Grotesque 600. Body: Inter. Labels and code: IBM Plex Mono. The SVG files outline all text, so they need no font.

## Files

| File | Use |
|---|---|
| `svg/mark.svg`, `svg/mark-white.svg` | Mark on light / dark backgrounds (transparent) |
| `svg/mark-mono-black.svg`, `svg/mark-mono-white.svg` | One color (print, stamps, embossing) |
| `svg/logo-horizontal*.svg` | Mark + wordmark, default lockup (README header, website nav) |
| `svg/logo-stacked*.svg` | Mark above wordmark (square spaces, splash) |
| `svg/wordmark*.svg` | Wordmark alone |
| `svg/icon.svg` | App icon, dark tile, 64 px and up |
| `svg/icon-light.svg` | App icon on a paper tile |
| `svg/icon-small.svg` | 24 to 48 px: no arrowhead, thicker edge |
| `svg/icon-micro.svg` | 16 px: bigger nodes and dot, thick edge |
| `svg/icon-maskable.svg` | PWA maskable icon (mark inside the safe zone) |
| `svg/og-image.svg` | Social preview, 1200 x 630 |
| `png/icon-{16,32,48,64,128,192,256,512,1024}.png` | Raster app icons (16 uses micro, 32 and 48 use small) |
| `png/apple-touch-icon.png` | 180 x 180, full bleed |
| `png/icon-maskable-512.png`, `png/icon-light-512.png` | PWA maskable, light tile |
| `png/mark-512.png`, `png/mark-white-512.png` | Mark, transparent |
| `png/logo-*.png` | Lockups, transparent |
| `png/og-image.png` | Social preview |
| `favicon.ico` | 16, 32 and 48 px |

Marketing images (banners, posts, avatars) are in `assets/marketing/`, outside this folder, so the plugin build does not ship them.

## Rules

- Clear space around the mark: at least the width of one node (1/4 of the mark height).
- Smallest size: mark 24 px with `icon-small`, 16 px only with `icon-micro`.
- Keep the coral node and the indigo dot in their places: do not swap them, recolor the edge, rotate the mark, or add effects.
- Do not use "draw.io" / "drawio" in the name or next to the logo.
