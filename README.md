# NANO

A minimalist, keyboard-first AI study helper for Chrome. Select a question on screen or highlight it, and a short answer appears as plain text in the corner of the page. There are no sidebars, chat windows, dimmed screens or animations.

```
B · CPU
```

| Shortcut | What it does |
|---|---|
| **Alt + C** | Select a screen region. The cursor turns into a crosshair; drag around the question. |
| **Alt + X** | Answer the text you highlighted. |
| **Alt + Q** | Answer the question that's visible on screen (sends on-screen text only). |
| **Alt + Shift + E** | Expand or collapse the explanation. Plain **Alt + E** also works while an answer is showing. |
| **Esc** | Cancel a selection or dismiss the answer. |

On a Mac, Alt is the **Option** key.

## Answer modes

Switch modes from the toolbar icon or the settings page.

- **Quick**: just the answer, e.g. `B · Mitochondria`, `x = 7`, `A and D`, `True`. The explanation is already loaded, so Alt+Shift+E shows it instantly.
- **Explain**: the answer plus a short explanation.
- **Hint**: a nudge that doesn't reveal the answer.
- **Verify**: highlight your own working or answer, and NANO checks it and points out mistakes.

If the model can't read the question (it's cut off, blurry or missing options), NANO says so instead of guessing. Ambiguous questions are flagged as ambiguous.

## Install (unpacked)

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/neljalvarez/liwa.git
cd liwa
npm install
npm run build
```

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist` folder.
4. The settings page opens automatically. Add an API key (see below).
5. Click the NANO toolbar icon and turn on **On for this site** or **On for all websites**.

After pulling changes, run `npm run build` again and click the reload icon on NANO's card in `chrome://extensions`.

## Get a Gemini API key (free tier)

1. Go to <https://aistudio.google.com/apikey> and sign in with a Google account.
2. Click **Create API key** and copy it.
3. In NANO settings, choose **Google Gemini**, paste the key and click **Test**.

The default model is `gemini-flash-latest`, which always points at Google's current Flash model and supports images. Click **Load** next to the model box to pick a different one. See [docs/PROVIDERS.md](docs/PROVIDERS.md) for Anthropic, OpenAI and local models.

> **Costs:** Gemini's free tier has rate limits but no charge. Anthropic and OpenAI bill per request (usually a fraction of a cent per question). A Claude Pro or ChatGPT Plus subscription **does not** include API access. Local models (Ollama, LM Studio) are free but need a capable computer.

## Privacy

- NANO does nothing until you press a shortcut. It never captures screenshots in the background or watches what you browse.
- It uses Chrome's `activeTab` permission, so it only gets access to a tab when you press a shortcut or click its icon. It has no "read all websites" permission.
- Only the selected region, the highlighted text, or (for Alt+Q) up to 6,000 characters of on-screen text is sent, straight to the AI provider you chose. Nothing goes to any other server.
- Screenshots are cropped in memory and thrown away right after the request.
- Your API key is stored in `chrome.storage.local` on this device. It isn't synced or put in the source code. Anyone with access to your Chrome profile could read it, so use a key you can revoke.
- History is **off** by default. When it's on, it keeps the last 50 answers locally.
- NANO never clicks or submits answers for you. It doesn't run on `chrome://` pages or the Chrome Web Store.

## Development

```bash
npm run dev        # rebuild on save (then reload the extension)
npm run typecheck  # TypeScript strict check
npm test           # unit tests (parser, crop maths, site rules)
npm run test:e2e   # loads the extension in Chromium and runs it end to end against a mock AI server
npm run zip        # build + nano-extension.zip
```

`test:e2e` needs a Chromium that allows unpacked extensions. Run `npx playwright-core install chromium` once, or set `CHROME_PATH` to Chrome for Testing. Branded Google Chrome ignores `--load-extension`.

## Project layout

```
public/            manifest.json, popup/options HTML, ui.css, icons
src/
  background.ts    service worker: shortcut handler, request manager (timeouts, cancel, dedupe, retry)
  capture.ts       captureVisibleTab + crop (handles DPR, zoom, scroll, capture rate limit)
  content.ts       region selection overlay + corner result, in a closed Shadow DOM
  extract.ts       highlighted-text and on-screen-text readers (injected on demand)
  prompt.ts        system prompt, mode instructions, JSON schemas
  parser.ts        validates model output, turns it into the one-line answer
  providers/       gemini, anthropic, openai, local/OpenAI-compatible adapters
  settings.ts      settings, approved sites, local history
  options.ts       settings page
  popup.ts         toolbar popup
tests/             unit tests + end-to-end test
docs/              provider guide, testing checklist, troubleshooting
```

More docs: [Providers](docs/PROVIDERS.md) · [Testing checklist](docs/TESTING.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Development checklist](CHECKLIST.md)

## Known limitations

- Chrome blocks extensions on `chrome://` pages, the Web Store, the built-in PDF viewer and some other pages. NANO shows a `!` badge there.
- Alt+C captures what's visible in the tab. Content outside the viewport, or inside cross-origin video/canvas elements Chrome won't capture, can't be included.
- Alt+X reads highlighted text in the page and same-site frames. Some cross-site embedded frames can't be read; use Alt+C there.
- Pinch-zoom on a trackpad can shift the selection slightly. Ctrl +/- browser zoom is fully supported.
- Response time depends on the AI provider and your connection. NANO's own work (cropping, parsing, drawing) takes milliseconds.
- AI models can be wrong, especially on long calculations or diagrams. Use Explain mode to check the reasoning.
