export type ProviderErrorKind =
  | 'config'
  | 'auth'
  | 'not_found'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'blocked'
  | 'bad_response';

export class ProviderError extends Error {
  constructor(
    public kind: ProviderErrorKind,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export interface ProviderCall {
  model: string;
  apiKey: string;
  baseUrl?: string;
  system: string;
  userText: string;
  image?: { mime: string; base64: string };
  signal: AbortSignal;
}

export interface ProviderAdapter {
  label: string;
  supportsVision: boolean;
  /** Returns the model's raw structured output (object or JSON string). */
  generate(call: ProviderCall): Promise<unknown>;
  listModels(apiKey: string, baseUrl?: string, signal?: AbortSignal): Promise<string[]>;
}

/** fetch() wrapper that maps transport and HTTP failures to ProviderError. */
export async function request(url: string, init: RequestInit, providerLabel: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (init.signal?.aborted) {
      const reason = (init.signal as AbortSignal).reason;
      if (reason === 'timeout') throw new ProviderError('timeout', `${providerLabel} took too long to respond.`);
      throw new ProviderError('cancelled', 'Cancelled');
    }
    throw new ProviderError('network', `Can't reach ${providerLabel}. Check your connection.`);
  }

  let body: any = null;
  const text = await res.text().catch(() => '');
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (res.ok) {
    if (body === null) throw new ProviderError('bad_response', `${providerLabel} sent an unreadable response.`);
    return body;
  }

  const apiMessage: string =
    body?.error?.message || (typeof body?.error === 'string' ? body.error : '') || body?.message || '';
  const lower = String(apiMessage).toLowerCase();

  if (res.status === 401 || res.status === 403 || lower.includes('api key not valid') || lower.includes('api_key_invalid')) {
    throw new ProviderError('auth', `${providerLabel} rejected the API key.`);
  }
  if (res.status === 404) {
    throw new ProviderError('not_found', `Model not found on ${providerLabel}. Pick another model in settings.`);
  }
  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'));
    const wait = Number.isFinite(ra) && ra > 0 ? ra : undefined;
    const quota = lower.includes('quota');
    throw new ProviderError(
      'rate_limit',
      quota
        ? `${providerLabel} quota reached. Wait or check your plan.`
        : `Rate limited by ${providerLabel}${wait ? ` · retry in ${wait}s` : ' · wait a moment'}.`,
      wait,
    );
  }
  if (res.status >= 500) {
    throw new ProviderError('server', `${providerLabel} is having problems (${res.status}). Try again.`);
  }
  const short = String(apiMessage).split('\n')[0].slice(0, 120);
  throw new ProviderError('bad_response', `${providerLabel} error ${res.status}${short ? ': ' + short : ''}`);
}
