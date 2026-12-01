import type { ProviderId } from '../types';
import { anthropic } from './anthropic';
import type { ProviderAdapter } from './base';
import { gemini } from './gemini';
import { compatible, openai } from './openai';

export const PROVIDERS: Record<ProviderId, ProviderAdapter> = {
  gemini,
  anthropic,
  openai,
  compatible,
};

export { ProviderError } from './base';
