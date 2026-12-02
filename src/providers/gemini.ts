import { ANSWER_GEMINI_SCHEMA } from '../prompt';
import { ProviderError, request, type ProviderAdapter } from './base';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const gemini: ProviderAdapter = {
  label: 'Gemini',
  supportsVision: true,

  async generate({ model, apiKey, system, userText, image, signal }) {
    if (!apiKey) throw new ProviderError('config', 'Add a Gemini API key in NANO settings.');
    const parts: any[] = [{ text: userText }];
    if (image) parts.push({ inlineData: { mimeType: image.mime, data: image.base64 } });

    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: ANSWER_GEMINI_SCHEMA,
        // Fixed seed: asking the same question twice should give the same answer.
        seed: 7,
      },
    };

    const data = await request(
      `${BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal,
      },
      'Gemini',
    );

    if (data?.promptFeedback?.blockReason) {
      throw new ProviderError('blocked', `Gemini blocked this request (${data.promptFeedback.blockReason}).`);
    }
    const cand = data?.candidates?.[0];
    if (!cand) throw new ProviderError('bad_response', 'Gemini returned no answer.');
    if (cand.finishReason && !['STOP', 'MAX_TOKENS'].includes(cand.finishReason)) {
      throw new ProviderError('blocked', `Gemini stopped early (${cand.finishReason}).`);
    }
    const text = (cand.content?.parts ?? [])
      .filter((p: any) => typeof p.text === 'string' && !p.thought)
      .map((p: any) => p.text)
      .join('');
    if (!text) throw new ProviderError('bad_response', 'Gemini returned an empty answer.');
    return text;
  },

  async listModels(apiKey, _baseUrl, signal) {
    if (!apiKey) throw new ProviderError('config', 'Add a Gemini API key first.');
    const data = await request(
      `${BASE}/models?pageSize=200`,
      { headers: { 'x-goog-api-key': apiKey }, signal },
      'Gemini',
    );
    return (data?.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''))
      .filter((n: string) => /gemini/i.test(n) && !/(tts|image|embedding|live|audio|transcribe|veo|omni)/i.test(n));
  },
};
