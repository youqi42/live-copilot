import type { Mood, MoodReading } from '../core/insights/sentiment';
import type { AiState } from '../core/ai/types';

/** Claude's summary is shown while it is this fresh. */
export const INSIGHT_FRESH_MS = 45_000;

/** Which scorer is behind the numbers right now. */
export function scorerLabel(ai?: AiState): string {
  const t = ai?.tagger;
  if (!t || t.state === 'off') return 'keywords';
  if (t.state === 'loading') return `keywords · model ${Math.round((t.progress ?? 0) * 100)}%`;
  if (t.state === 'error') return 'keywords · model failed';
  return 'on-device model';
}

const SHOW: Mood[] = ['excited', 'positive', 'confused', 'frustrated', 'hostile'];
const LABEL: Record<Mood, string> = { excited: 'Excited', positive: 'Positive', neutral: 'Neutral', confused: 'Confused', frustrated: 'Frustrated', hostile: 'Hostile' };

export function moodWord(r: MoodReading): string {
  const nonNeutral = r.total - r.counts.neutral;
  if (nonNeutral < 3) return 'Quiet';
  if (r.share.hostile >= 0.2) return 'Hostile';
  if (r.share.frustrated + r.share.hostile >= 0.35) return 'Tense';
  if (r.share.confused >= 0.35) return 'Confused';
  if (r.share.excited >= 0.35) return 'Hyped';
  if (r.score >= 0.4) return 'Upbeat';
  return 'Mixed';
}

/** Stacked bar of chat mood over the last 3 minutes, with trend arrows vs the 3 minutes before. */
export function MoodBar({ r, compact, ai, now = Date.now() }: { r: MoodReading; compact?: boolean; ai?: AiState; now?: number }) {
  const ins = ai?.insight && now - ai.insight.at < INSIGHT_FRESH_MS ? ai.insight : null;
  const word = moodWord(r);
  const trend = r.prevScore == null ? '' : r.score - r.prevScore >= 0.15 ? '▲' : r.prevScore - r.score >= 0.15 ? '▼' : '';
  return (
    <div className={'mood' + (compact ? ' compact' : '')}>
      <div className="mood-h">
        <span className={'mood-word ' + word.toLowerCase()}>
          {word} {trend && <span className={trend === '▲' ? 'up' : 'down'}>{trend}</span>}
        </span>
        <span className="muted">chat mood · last 3 min · {r.total} real comments · {scorerLabel(ai)}</span>
      </div>
      {ins && (
        <div className="ai-summary" title={`${ins.provider} · read ${ins.comments} comments in ${(ins.latencyMs / 1000).toFixed(1)}s`}>
          <b>{ins.moodWord}</b> {ins.summary}
        </div>
      )}
      <div className="mood-bar" role="img" aria-label={SHOW.map((m) => `${LABEL[m]} ${Math.round(r.share[m] * 100)}%`).join(', ')}>
        {SHOW.map((m) => (r.share[m] > 0 ? <i key={m} className={'m-' + m} style={{ width: `${r.share[m] * 100}%` }} /> : null))}
      </div>
      <div className="mood-legend">
        {SHOW.map((m) => {
          const d = r.share[m] - r.prevShare[m];
          return (
            <span key={m} className={r.share[m] ? '' : 'zero'}>
              <i className={'dot m-' + m} />
              {LABEL[m]} {Math.round(r.share[m] * 100)}%{Math.abs(d) >= 0.1 ? (d > 0 ? ' ↑' : ' ↓') : ''}
            </span>
          );
        })}
      </div>
    </div>
  );
}
