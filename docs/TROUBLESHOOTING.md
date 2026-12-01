# Troubleshooting

**Nothing happens when I press a shortcut**
- Open `chrome://extensions/shortcuts` and check NANO's shortcuts. If one is blank, another extension or app already uses it. Pick a different combination.
- Click the page first so it has keyboard focus (shortcuts don't fire while the address bar is focused).
- A `!` on the NANO icon means Chrome doesn't allow extensions on this page (`chrome://`, Web Store, PDF viewer). Hover the icon for the reason.

**"NANO is off on this site"**
Click the NANO toolbar icon and turn on **On for this site** or **On for all websites**.

**"NANO was updated · reload this page"**
The extension was reloaded or updated while the tab was open. Refresh the page.

**"Add a Gemini API key" / "rejected the API key"**
Open settings, paste the key again (no spaces) and click **Test**. Make sure the key is for the provider that's selected.

**"Model not found"**
Click **Load** next to the model box and choose one from the list. Model names change over time.

**"Rate limited" / "quota reached"**
The provider is limiting requests (common on Gemini's free tier). Wait a minute, use a Flash-Lite model, or enable billing with the provider.

**"took too long to respond"**
Slow connection or a busy model. Raise **Request timeout** in settings or switch to a faster model.

**"Can't read the question"**
The model couldn't see the whole question. Drag a box that includes the full question and every option, or zoom the page in a little before selecting.

**"Couldn't understand the model's reply"**
The model didn't return valid JSON (mostly small local models). Try again or use a stronger model.

**Wrong answer**
Switch to **Explain** mode to see the reasoning, or try a stronger model (a Pro model for hard maths). Crop tightly so unrelated text isn't included.

**Answer is hard to read**
Settings → Text colour: set **Dark text** or **Light text** manually, and raise the text size.

**Alt+E opens Chrome's menu**
On Windows and Linux, Chrome uses Alt+E for its menu, so NANO's registered shortcut is **Alt+Shift+E**. Plain Alt+E still works when the page receives the key.

**Local model: network error**
Check the server is running and the URL ends in `/v1`. For Ollama, start it with `OLLAMA_ORIGINS=chrome-extension://* ollama serve`. Approve the permission prompt when you click Test.

**Debugging**
`chrome://extensions` → NANO → **Service worker** → Console. Each request logs provider time and local parsing time.
