# AI provider configuration

Open NANO settings (toolbar icon → **Settings**, or right-click the icon → **Options**). Pick a provider, paste a key, choose a model and click **Test**. The test sends one tiny multiple-choice question and checks the answer comes back in the right format.

Requests go directly from the extension's background service worker to the provider. There is no NANO server.

## Google Gemini (recommended, free tier)

- Key: <https://aistudio.google.com/apikey>
- Default model: `gemini-flash-latest` (an alias Google keeps pointed at the current Flash model; supports images).
- Click **Load** to list every model your key can use. Flash and Flash-Lite models are the fastest. Pro models are slower but stronger on hard maths.
- The free tier is rate-limited. If you see "Rate limited" or "quota reached", wait a minute or turn on billing in Google AI Studio.
- NANO uses Gemini's JSON schema mode (`responseSchema`), so answers always come back structured.

## Anthropic (Claude API)

- Key: <https://console.anthropic.com> → API keys. This is billed separately: **a Claude Pro subscription does not include API credits.**
- Default model: `claude-haiku-5-5` (fast and cheap, supports images). Click **Load** to see the others.
- NANO sends the `anthropic-dangerous-direct-browser-access` header, which Anthropic requires for calls made from a browser. It forces a `submit_answer` tool call so the output always matches the schema.

## OpenAI

- Key: <https://platform.openai.com/api-keys> (billed separately from ChatGPT Plus).
- Default model: `gpt-5-mini`. Click **Load** to choose another vision-capable model.
- Uses Structured Outputs (`json_schema`, strict).

## Local / OpenAI-compatible

Works with any server that offers `/v1/chat/completions`: Ollama, LM Studio, llama.cpp server, vLLM, or hosted gateways like OpenRouter.

| Server | URL to enter |
|---|---|
| Ollama | `http://localhost:11434/v1` |
| LM Studio | `http://localhost:1234/v1` |
| llama.cpp | `http://localhost:8080/v1` |

1. Start the server and load a **vision** model if you want Alt+C (for example `qwen2.5vl`, `llama3.2-vision` or `gemma3` in Ollama).
2. Enter the URL and the exact model name, then click **Test**. Chrome asks you once to let NANO reach that address.
3. A key is usually not needed for local servers.

**Ollama only:** if the test fails with a network error, allow extension origins before starting Ollama:
`OLLAMA_ORIGINS=chrome-extension://* ollama serve`

Small local models make more mistakes and may ignore the JSON format. NANO will say "Couldn't understand the model's reply" rather than show a broken answer.

## Why the key is stored in the extension

A browser extension can't truly hide a secret from someone with access to the same Chrome profile. NANO keeps the key in `chrome.storage.local`: it's never synced, never in source code, and never sent anywhere except the provider. For extra safety:

- Use a dedicated key with a spending limit (Anthropic/OpenAI consoles) or the free Gemini tier.
- Revoke the key from the provider's dashboard if the device is shared or lost.
- For a team or classroom, put a small proxy in front of the provider (for example a Vercel function holding the key) and point the **Local / OpenAI-compatible** provider at it. The extension then only knows the proxy URL.
