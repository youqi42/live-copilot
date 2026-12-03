import type { LlmProvider } from '../../core/ai/types';
import { AnthropicProxyProvider } from './anthropic-proxy';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export function createProvider(cfg: { model: () => string; proxyUrl: () => string | undefined }): LlmProvider {
  return new AnthropicProxyProvider(cfg.proxyUrl, cfg.model);
}
