# Testing checklist

## Automated

| Command | Covers |
|---|---|
| `npm run typecheck` | Strict TypeScript across all modules |
| `npm test` | 19 unit tests: answer formatting (`B · CPU`, `A and D`, `x = 7`), original lettering kept, unreadable/ambiguous never shown as answers, no confidence percentages, hint mode hides the answer, JSON extraction from messy replies, crop maths at DPR 2 / 125% zoom / clamped / downscaled, tiny selections rejected, page text fenced as untrusted, site approval, restricted URLs |
| `npm run test:e2e` | Loads the built extension in Chromium with a mock AI server and checks 14 flows: unapproved site sends nothing; Alt+X highlight; Esc dismiss; no-selection message; Alt+Q visible text; explanation toggle; Alt+C crop size matches the dragged box; crop after scrolling + 125% zoom (including Chrome's 2-captures-per-second limit); Esc cancels selection with no request; HTTP 429 message; hint mode hides the answer; auto contrast on a dark page; `chrome://` refused with a badge; duplicate requests collapsed |

Last run: all passing (unit 19/19, e2e 14/14).

## Manual (with a real key)

Tick each item on your own machine.

**Pages**
- [ ] Light page: answer readable in dark text
- [ ] Dark page: answer readable in light text
- [ ] Busy or image background: text halo keeps it readable
- [ ] Multiple-choice practice question (Alt+C and Alt+X)
- [ ] "Select all that apply" question → `A and D` style answer
- [ ] Maths with notation (fractions, exponents, √) via Alt+C
- [ ] Physics numeric answer includes units
- [ ] Code question (highlight the snippet)
- [ ] Image-based question (diagram/graph) via Alt+C
- [ ] Cut-off screenshot → "Can't read the question", not a guess

**Display and input**
- [ ] Browser zoom 67%, 100%, 150% (Ctrl + / −): crop matches the box
- [ ] High-DPI / Retina screen: small text in crops is sharp
- [ ] Narrow window and full-screen: answer stays in its corner
- [ ] Each corner position in settings
- [ ] Text size 11 → 18
- [ ] "Hide answer after" timer; Esc dismisses at any time

**Network and errors**
- [ ] Slow connection (DevTools → Network → Slow 3G on the service worker): "Analyzing…" stays, then answers or times out cleanly
- [ ] Wrong key → "rejected the API key"
- [ ] Wrong model name → "Model not found"
- [ ] Rapid repeated requests → rate-limit message, no crash
- [ ] Press Esc during "Analyzing…" → request cancelled, nothing appears later

**Shortcuts and pages**
- [ ] Another extension already using Alt+C → shows "Not set" in settings; reassign in `chrome://extensions/shortcuts`
- [ ] `chrome://settings`, Chrome Web Store, PDF viewer → `!` badge, nothing sent
- [ ] Site not approved → "NANO is off on this site"
