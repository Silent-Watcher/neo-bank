# design/ — the source of truth for the frontend template

| Path                                        | What it is                                                                                                   | Trust                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `screens/light/*.png`, `screens/dark/*.png` | 53 reference frames per theme (390×844 @2x, fa-IR). **This is "the design".** Pixel-perfect = matching these | Highest                            |
| `screen-map.json`                           | Every frame → its state (+ `?fixture=` url while in development) + test data + masks + `knownDiff`           | Highest (it drives the comparison) |
| `tokens/tokens.computed.json`               | Every CSS variable, resolved, in light and dark                                                              | Exact                              |
| `tokens/styles.computed.json`               | Computed styles of real elements (buttons, inputs, OTP, sheet…) in both themes                               | Exact                              |
| `REPORT.md`                                 | Stack, tokens, components, screens, states, validation, Persian copy. **Its backend parts are obsolete**     | UI: high · API: ignore             |
| `assets/icons/*.svg`                        | 25 icons (lucide + a custom national-ID icon), `currentColor`, with RTL notes in REPORT §6                   | Exact                              |
| `assets/fonts/`                             | Vazirmatn variable woff2 + OFL licence                                                                       | Exact                              |
| `assets/illustrations/`                     | Welcome poster                                                                                               | Exact                              |

The brand wordmark and app icon are **not** included. The template uses a placeholder from `src/config/brand.ts` (masked in the diff via `[data-brand-wordmark]`).

## How pixel-perfect is measured

Released screens (the enrollment): `apps/frontend/e2e/design.spec.ts` brings the app into each state the real way, against the backend, and compares it with its frame.

```
docker compose up -d                                       # Postgres and Silo; Redis must run too
pnpm --filter frontend exec playwright test e2e/design.spec.ts           # every state, both themes
```

Screens still in development, opened through their dev-only `?fixture=` url:

```
pnpm --filter frontend dev
node scripts/diff-all.mjs E14                              # both themes → .design-diff/SCOREBOARD.md
node scripts/diff-all.mjs E14 --theme dark                 # one theme
```

Open `.design-diff/<theme>/<state>/compare.png`: design | actual | diff. Red outlines doubled = offset; solid red = color; height Δ = missing/extra content.

## Replacing these screenshots with Figma frames (for students)

Export the Figma frames at **2x**, use the same file names, and drop them into `screens/light` and `screens/dark`. Nothing else changes.
