import { useMemo, useState } from 'react';
import type { ChatMessage } from '../adapters/types';
import { splitComments, type RepeatReason } from '../core/insights/comments';
import { ago } from './format';
import { moodOf } from '../core/insights/sentiment';
import type { TagMap } from '../core/ai/types';
import { REQUEST_LABELS } from '../core/insights/requests';
import type { Labeler } from '../core/products/label';
import { cartLabel } from './sell';

const REASON: Record<RepeatReason, string> = { giveaway: 'many viewers', preset: 'preset', spam: 'same viewer', emoji: 'emoji' };

/** Live comment log: real comments in the main list, repeated ones (giveaway entries, presets, spam) grouped above it. */
export function CommentLog({ messages, now, max = 60, chips = 4, label, tags }: { messages: ChatMessage[]; now: number; max?: number; chips?: number; label?: Labeler; tags?: TagMap }) {
  const [showAll, setShowAll] = useState(false);
  const split = useMemo(() => splitComments(messages, now), [messages, Math.floor(now / 2000)]);
  const groups = showAll ? split.repeated : split.repeated.slice(0, chips);
  return (
    <div className="comment-log">
      {split.repeated.length > 0 && (
        <div className="repeats">
          <div className="repeats-h">
            <span>
              Repeated · {split.repeatedCount} hidden
            </span>
            {split.repeated.length > chips && (
              <button className="link" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Less' : `All ${split.repeated.length}`}
              </button>
            )}
          </div>
          <div className="chips">
            {groups.map((g) => (
              <span key={g.key} className={'chip ' + g.reason} title={`${g.users} viewer${g.users === 1 ? '' : 's'} · ${REASON[g.reason]}`}>
                <span className="txt">{g.sample}</span> <b>×{g.count}</b>
              </span>
            ))}
          </div>
        </div>
      )}
      {split.real.length === 0 && <div className="muted">No real comments in the last 10 min</div>}
      <ul className="log">
        {split.real.slice(0, max).map((m) => (
          <li key={m.id}>
            <span className="when">{ago(m.createdAt, now)}</span>
            <i className={'dot m-' + moodOf(m, tags)} title={`${moodOf(m, tags)}${tags?.[m.id] ? ' (model)' : ' (keywords)'}`} />
            <b className="who">{m.nickname}</b>
            {m.cartProductNos?.length ? <span className="tag cart" title={m.cartProductNos.map((n) => (label ? label(n) : '#' + n)).join('\n')}>cart {label ? cartLabel(m.cartProductNos, label, m.cartMoreCount) : '#' + m.cartProductNos.join(', #')}</span> : m.badges.includes('bought_this_live') ? <span className="tag cust">customer</span> : m.purchaseCount ? <span className="tag reg">bought {m.purchaseCount}x</span> : null}
            <span className="msg">{m.text}</span>
            {tags?.[m.id] && tags[m.id]!.intent !== 'none' && <span className="tag intent">{REQUEST_LABELS[tags[m.id]!.intent as keyof typeof REQUEST_LABELS]}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
