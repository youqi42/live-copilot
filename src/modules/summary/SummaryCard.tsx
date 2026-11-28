import { useEffect, useState } from 'react';
import type { SlotProps } from '../../dashboard/slots';
import { SUMMARY_INTERVAL_MS } from '../../core/reports/summary';

const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5);
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Operator module: a summary every 5 minutes, earlier ones kept, copy for Slack, Lark or WhatsApp. */
export function SummaryCard({ state, now, send }: SlotProps) {
  const reports = state.reports ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const latest = reports.at(-1);
  // Follow the newest report unless the operator picked an older one.
  useEffect(() => {
    if (pick && !reports.some((r) => r.id === pick)) setPick(null);
  }, [reports, pick]);
  const r = reports.find((x) => x.id === pick) ?? latest;
  const nextIn = latest ? latest.to + SUMMARY_INTERVAL_MS - now : null;

  const copy = async () => {
    if (!r) return;
    try {
      await navigator.clipboard.writeText(r.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };

  return (
    <div className="card summary grow">
      <div className="summary-h">
        <h2>Summary · every 5 min</h2>
        <span className="muted small">{nextIn != null ? `next in ${mmss(nextIn)}` : 'first one 5 min after the LIVE starts'}</span>
      </div>
      <div className="summary-actions">
        {reports.length > 1 && (
          <select value={r?.id ?? ''} onChange={(e) => setPick(e.target.value === latest?.id ? null : e.target.value)} aria-label="Earlier summaries">
            {[...reports].reverse().map((x) => (
              <option key={x.id} value={x.id}>
                {hhmm(x.from)}–{hhmm(x.to)}
                {x.id === latest?.id ? ' (latest)' : ''}
              </option>
            ))}
          </select>
        )}
        <button className="done" onClick={() => send({ kind: 'make-summary' })}>
          Summarize now
        </button>
        <button className="done" onClick={copy} disabled={!r} title="Copy as text for Slack, Lark or WhatsApp">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {!r && <div className="muted">No summary yet.</div>}
      {r && (
        <div className="summary-body">
          <div className="muted small">
            {hhmm(r.from)}–{hhmm(r.to)}
            {r.bulletsBy === 'llm' ? ' · written by Claude' : ''}
          </div>
          <ul className="bullets">
            {r.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
          {r.flags.length > 0 && (
            <>
              <h3>Flags</h3>
              <ul className="flags">
                {r.flags.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
          {r.requests.length > 0 && (
            <>
              <h3>Requests</h3>
              <ul>
                {r.requests.map((q, i) => (
                  <li key={i}>
                    <b>{q.productNo != null ? (q.title ?? `#${q.productNo}`) : q.label}</b> {q.productNo != null ? <span className="muted">{q.label.toLowerCase()}</span> : null} · {q.viewers}
                    {q.sample ? <span className="muted"> · “{q.sample}”</span> : null}
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.questions.length > 0 && (
            <>
              <h3>Buyer questions</h3>
              <ul>
                {r.questions.map((q, i) => (
                  <li key={i}>
                    “{q.text}” <span className="muted">· {q.viewers}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.readOnAir.length > 0 && (
            <>
              <h3>Read on air</h3>
              <ul>
                {r.readOnAir.map((c, i) => (
                  <li key={i}>
                    <b>{c.nickname}</b>
                    {c.buyer ? <span className="muted"> · buyer</span> : null}: “{c.text}”
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="muted small">Moderation: {r.moderation.enabled ? `${r.moderation.muted.length} muted` : 'read-only, no mutes'}</div>
        </div>
      )}
    </div>
  );
}
