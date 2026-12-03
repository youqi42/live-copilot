// On-device chat tagger: multilingual-e5-small (int8, ~118 MB, downloaded once from Hugging Face and
// cached by the browser), nearest labeled examples, plus a small keyword bonus. Runs on WASM (CPU,
// one thread), so it never competes with WebGPU work such as captions.

import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { registerHandler } from './host';
import { INTENT_EXAMPLES, MOOD_EXAMPLES } from '../core/ai/examples';
import { buildIndex, classify, type LabeledIndex } from '../core/ai/knn';
import { keywordTag } from '../core/ai/keywords';
import type { CommentTag, Intent } from '../core/ai/types';
import type { Mood } from '../core/insights/sentiment';

export const TAGGER_MODEL = 'Xenova/multilingual-e5-small';
const PREFIX = 'query: ';

env.allowLocalModels = false;
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: string; numThreads?: number; proxy?: boolean } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = chrome.runtime.getURL('ort/');
  onnx.wasm.numThreads = 1;
}

let fe: FeatureExtractionPipeline | null = null;
let moodIdx: LabeledIndex<Mood> | null = null;
let intentIdx: LabeledIndex<Intent> | null = null;
let loading: Promise<void> | null = null;

async function embed(texts: string[]): Promise<number[][]> {
  const out = await fe!(texts.map((t) => PREFIX + t), { pooling: 'mean', normalize: true });
  return out.tolist() as number[][];
}

function load(send: (e: Record<string, unknown>) => void) {
  loading ??= (async () => {
    const files = new Map<string, { loaded: number; total: number }>();
    send({ kind: 'status', state: 'loading', progress: 0, model: TAGGER_MODEL });
    fe = (await pipeline('feature-extraction', TAGGER_MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status !== 'progress' || !p.file) return;
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        let l = 0, t = 0;
        for (const f of files.values()) (l += f.loaded), (t += f.total);
        if (t) send({ kind: 'status', state: 'loading', progress: l / t, model: TAGGER_MODEL });
      },
    })) as FeatureExtractionPipeline;
    const moodTexts = Object.values(MOOD_EXAMPLES).flat();
    const intentTexts = Object.values(INTENT_EXAMPLES).flat();
    const vecs = await embed([...moodTexts, ...intentTexts]);
    moodIdx = buildIndex(MOOD_EXAMPLES, vecs.slice(0, moodTexts.length));
    intentIdx = buildIndex(INTENT_EXAMPLES, vecs.slice(moodTexts.length));
    send({ kind: 'status', state: 'ready', progress: 1, model: TAGGER_MODEL });
  })().catch((err) => {
    loading = null;
    send({ kind: 'status', state: 'error', model: TAGGER_MODEL, detail: String(err?.message ?? err) });
    throw err;
  });
  return loading;
}

export function tagWith(v: number[], text: string): CommentTag {
  const kw = keywordTag(text);
  const m = classify(moodIdx!, v, kw.mood !== 'neutral' ? kw.mood : null);
  const i = classify(intentIdx!, v, kw.intent !== 'none' ? kw.intent : null);
  return { mood: m.label, intent: i.label, moodConf: round(m.conf), intentConf: round(i.conf), by: 'model' };
}
const round = (x: number) => Math.round(x * 1000) / 1000;

registerHandler({
  name: 'tagger',
  async onMessage(msg, send) {
    if (msg.kind === 'load') return void (await load(send).catch(() => {}));
    if (msg.kind !== 'tag') return;
    await load(send);
    const items = msg.items as { id: string; text: string }[];
    const t0 = performance.now();
    const tags: Record<string, CommentTag> = {};
    // Small batches keep latency per comment low while chat is busy.
    for (let i = 0; i < items.length; i += 16) {
      const batch = items.slice(i, i + 16);
      const vecs = await embed(batch.map((x) => x.text.slice(0, 200)));
      batch.forEach((x, j) => (tags[x.id] = tagWith(vecs[j]!, x.text)));
    }
    send({ kind: 'tags', tags, ms: performance.now() - t0, n: items.length });
  },
});
