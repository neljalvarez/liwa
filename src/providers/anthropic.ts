import { ANSWER_JSON_SCHEMA } from '../prompt';
import { ProviderError, request, type ProviderAdapter } from './base';

function headers(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    // Required for requests that come from a browser/extension context.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

export const anthropic: ProviderAdapter = {
  label: 'Anthropic',
  supportsVision: true,

  async generate({ model, apiKey, system, userText, image, signal }) {
    if (!apiKey) throw new ProviderError('config', 'Add an Anthropic API key in NANO settings.');
    const content: any[] = [];
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } });
    content.push({ type: 'text', text: userText });

    // A forced tool call guarantees schema-shaped output.
    const data = await request(
      'https://api.anthropic.com/v1/messages',
      {
        method: 'POST',
        headers: headers(apiKey),
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          temperature: 0,
          system,
          messages: [{ role: 'user', content }],
          tools: [
            {
              name: 'submit_answer',
              description: 'Submit the structured answer.',
              input_schema: ANSWER_JSON_SCHEMA,
            },
          ],
          tool_choice: { type: 'tool', name: 'submit_answer' },
        }),
        signal,
      },
      'Anthropic',
    );
    const block = (data?.content ?? []).find((b: any) => b.type === 'tool_use');
    if (!block?.input) throw new ProviderError('bad_response', 'Anthropic returned no answer.');
    return block.input;
  },

  async listModels(apiKey, _b, signal) {
    if (!apiKey) throw new ProviderError('config', 'Add an Anthropic API key first.');
    const data = await request(
      'https://api.anthropic.com/v1/models?limit=100',
      { headers: headers(apiKey), signal },
      'Anthropic',
    );
    return (data?.data ?? []).map((m: any) => String(m.id));
  },
};
