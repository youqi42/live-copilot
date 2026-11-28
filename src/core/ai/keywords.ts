// Keyword tagger: the fallback when the on-device model is off, loading or failed.
import { classifyMood } from '../insights/sentiment';
import { requestType } from '../insights/requests';
import type { CommentTag } from './types';

export function keywordTag(text: string): CommentTag {
  return { mood: classifyMood(text), intent: requestType(text) ?? 'none', moodConf: 0, intentConf: 0, by: 'keywords' };
}
