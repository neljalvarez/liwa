import { ANSWER_JSON_SCHEMA } from '../prompt';
import { ProviderError, request, type ProviderAdapter, type ProviderCall } from './base';

function buildMessages({ system, userText, image }: ProviderCall) {
  const content: any[] = [{ type: 'text', text: userText }];
  if (image) content.push({ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } });
  return [
    { role: 'system', content: system },
    { role: 'user', content },
  ];
}

function extractContent(data: any, label: string): string {
  const msg = data?.choices?.[0]?.message;
  if (msg?.refusal) throw new ProviderError('blocked', `${label} declined this request.`);
  const text = typeof msg?.content === 'string' ? msg.content : '';
  if (!text) throw new ProviderError('bad_response', `${label} returned an empty answer.`);
  return text;
}

function cleanBase(url: string | undefined, fallback: string): string {
  return (url || fallback).replace(/\/+$/, '');
}

/** Official OpenAI API (strict JSON schema). */
export const openai: ProviderAdapter = {
  label: 'OpenAI',
  supportsVision: true,

  async generate(call) {
    if (!call.apiKey) throw new ProviderError('config', 'Add an OpenAI API key in NANO settings.');
    const data = await request(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${call.apiKey}` },
        body: JSON.stringify({
          model: call.model,
          messages: buildMessages(call),
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'nano_answer', strict: true, schema: ANSWER_JSON_SCHEMA },
          },
        }),
        signal: call.signal,
      },
      'OpenAI',
    );
    return extractContent(data, 'OpenAI');
  },

  async listModels(apiKey, _b, signal) {
    if (!apiKey) throw new ProviderError('config', 'Add an OpenAI API key first.');
    const data = await request(
      'https://api.openai.com/v1/models',
      { headers: { Authorization: `Bearer ${apiKey}` }, signal },
      'OpenAI',
    );
    return (data?.data ?? [])
      .map((m: any) => String(m.id))
      .filter((id: string) => /^(gpt|o\d|chatgpt)/i.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding)/i.test(id))
      .sort();
  },
};

/** Any server that speaks the OpenAI chat-completions API: Ollama, LM Studio, llama.cpp, vLLM, OpenRouter... */
export const compatible: ProviderAdapter = {
  label: 'Local / compatible server',
  supportsVision: true,

  async generate(call) {
    if (!call.baseUrl) throw new ProviderError('config', 'Set the server URL in NANO settings.');
    if (!call.model) throw new ProviderError('config', 'Set a model name in NANO settings.');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (call.apiKey) headers.Authorization = `Bearer ${call.apiKey}`;
    const data = await request(
      `${cleanBase(call.baseUrl, '')}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: call.model,
          messages: buildMessages(call),
          response_format: { type: 'json_object' },
          temperature: 0,
          seed: 7,
          stream: false,
        }),
        signal: call.signal,
      },
      'the local server',
    );
    return extractContent(data, 'The local server');
  },

  async listModels(apiKey, baseUrl, signal) {
    if (!baseUrl) throw new ProviderError('config', 'Set the server URL first.');
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const data = await request(`${cleanBase(baseUrl, '')}/models`, { headers, signal }, 'the local server');
    return (data?.data ?? []).map((m: any) => String(m.id)).sort();
  },
};
