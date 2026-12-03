import type { AiSettings, AiState } from '../core/ai/types';
import type { PanelToWorker } from '../shared/protocol';
import { scorerLabel } from './MoodBar';

const LOCAL_MODELS = [
  ['default', 'Your Claude Code default'],
  ['haiku', 'Haiku (fastest)'],
  ['sonnet', 'Sonnet'],
  ['opus', 'Opus (slowest)'],
] as const;

/** Switches for the two inference layers. Lives in the side panel (the control surface). */
export function AiSettingsPanel({ ai, send }: { ai?: AiState; send: (m: PanelToWorker) => void }) {
  if (!ai) return <div className="muted small">Reload the extension to turn on AI analysis.</div>;
  const set = (patch: Partial<AiSettings>) => send({ kind: 'ai-settings', patch });
  const t = ai.tagger;
  const local = ai.flavor === 'local';
  return (
    <div className="ai-settings">
      <label className="row">
        <input type="checkbox" checked={t.state !== 'off'} onChange={(e) => set({ tagger: e.target.checked })} />
        <span>
          <b>On-device mood and intent model</b>
          <span className="muted small">
            {' '}
            {t.state === 'ready'
              ? `Ready · ${t.tagged} comments tagged${t.msPerComment != null ? ` · ${t.msPerComment} ms each` : ''}`
              : t.state === 'loading'
                ? `Downloading model (first time only, about 120 MB) · ${Math.round((t.progress ?? 0) * 100)}%`
                : t.state === 'error'
                  ? `Failed: ${t.detail ?? 'unknown error'}. Using keywords.`
                  : 'Off. Using keywords.'}
          </span>
        </span>
      </label>
      <label className="row">
        <input type="checkbox" checked={ai.llm.enabled} onChange={(e) => set({ llm: e.target.checked })} />
        <span>
          <b>{local ? 'Claude summary and suggestions (Claude Code on this Mac)' : 'Claude summary and suggestions'}</b>
          <span className="muted small">
            {' '}
            {!ai.llm.enabled
              ? 'Off'
              : ai.llm.busy
                ? 'Reading the last minute of chat…'
                : ai.llm.lastError
                  ? `Error: ${ai.llm.lastError}`
                  : ai.llm.status
                    ? `${ai.llm.status.ok ? 'Connected' : 'Not connected'} · ${ai.llm.status.detail}`
                    : 'Checking…'}
            {ai.insight && ai.llm.enabled ? ` · last run ${(ai.insight.latencyMs / 1000).toFixed(1)}s` : ''}
          </span>
        </span>
      </label>
      {ai.llm.enabled && (
        <div className="row sub">
          Every
          <select value={ai.llm.intervalSec} onChange={(e) => set({ intervalSec: Number(e.target.value) })}>
            {[5, 10, 15, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n}s
              </option>
            ))}
          </select>
          {local && (
            <select value={ai.llm.model} onChange={(e) => set({ model: e.target.value })}>
              {LOCAL_MODELS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <button className="link" onClick={() => send({ kind: 'ai-check' })}>
            Check
          </button>
        </div>
      )}
      <p className="muted small">
        Scoring now: {scorerLabel(ai)}. The on-device model runs in this browser and sends nothing out.{' '}
        {local
          ? 'With Claude on, the last minute of comment text, nicknames and product titles goes to Claude through your own Claude Code, about once per run. It uses your Claude plan.'
          : 'With Claude on, the last minute of comment text goes to Claude through the LIVE Copilot service.'}
      </p>
    </div>
  );
}
