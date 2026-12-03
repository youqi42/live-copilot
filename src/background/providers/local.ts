import type { LlmProvider } from '../../core/ai/types';
import { NativeClaudeProvider } from './native-claude';

export const DEFAULT_MODEL = 'default';
export function createProvider(cfg: { model: () => string; proxyUrl: () => string | undefined }): LlmProvider {
  return new NativeClaudeProvider(cfg.model);
}
