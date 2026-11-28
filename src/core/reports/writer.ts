// Registry for the optional LLM summary writer. The LLM module (local Claude helper or API build)
// calls setSummaryWriter(); the service worker uses getSummaryWriter() and falls back to the template.
import type { SummaryWriter } from './summary';

let writer: SummaryWriter | undefined;
export function setSummaryWriter(w: SummaryWriter | undefined): void {
  writer = w;
}
export function getSummaryWriter(): SummaryWriter | undefined {
  return writer;
}
