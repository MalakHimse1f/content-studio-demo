// One thing on a board. Hand-made on purpose; the pictures and posts in it are real.
import type { CSSProperties } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, LIBRARY_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { nameOf, pictureOf } from '../research/Thumb.tsx';
import { watch } from '../research/watching.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Editable } from './Editable.tsx';
import { jitter } from './hand.ts';
import { track } from './send.ts';
import { commentMark } from './commentMode.tsx';

const CLASS: Record<Doc<'boardItem'>['data']['kind'], string> = {
  brief: 'bcard bbrief', format: 'fmt', inspiration: 'bcard inspo', sheet: 'bcard bsheet', guide: 'bcard guide', palette: 'bcard bpal',
  reference: 'refc', link: 'bcard blink', sticky: 'stk', note: 'bnote',
};
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;

const Shot = ({ media, alt = '' }: { media: string; alt?: string }) => <div className="med ready"><img src={`/media/${media}`} alt={alt} draggable={false} /></div>;

type Props = { item: Doc<'boardItem'>; project: Doc<'project'>; selected: boolean; fresh: boolean; onDropped: () => void; /** The space it stands in and where that space begins. */ ws: string; from: number };

export function BoardCard({ item, project, selected, fresh, onDropped, ws, from, commenting }: Props & { commenting: boolean }) {
  const d = item.data;
  const docs = useStudio((s) => s.docs);
  const source = d.kind === 'inspiration' && d.refId ? (docs.get(d.refId) as Doc<'capture'> | undefined) : undefined;
  const sheet = (d.kind === 'sheet' || d.kind === 'guide') && d.refId ? (docs.get(d.refId) as Doc<'libraryItem'> | undefined) : undefined;
  const mine = d.author === 'user';
  const loose = d.kind === 'sticky' || d.kind === 'note';
  const tilt = jitter(item.id, loose ? 1.4 : 0.5);
  const label = d.title || d.kind;
  const save = (patch: { title?: string; text?: string }) => track(op('board_change', { id: item.id, ...patch }, item.workspaceId)).catch(failed);
  // Words the person wrote are theirs to change; the agent's cards are too, for the person.
  const words = (value: string, key: 'title' | 'text', className: string, placeholder = '') => (
    <Editable value={value} className={className} lines={key === 'text'} placeholder={placeholder} onSave={(v) => void save({ [key]: v })} fresh={fresh && loose && !d.text} onEmpty={onDropped}
      comment={key === 'text' || d.title ? { active: commenting, field: key, label: label + ' ' + key, paragraphs: key === 'text' } : undefined} />
  );
  const style = { left: from + d.x, top: d.y, '--r': `${tilt}deg`, ...(d.kind === 'note' ? { maxWidth: 280 } : {}) } as CSSProperties;

  let inside;
  switch (d.kind) {
    case 'brief':
      inside = (<>
        <div className="bk"><b>Brief</b><span>{PLATFORM_LABEL[project.data.platform]} {FORMAT_LABEL[project.data.format].toLowerCase()}</span></div>
        <div className="bb">{words(d.title, 'title', 'btitle')}{words(d.text, 'text', '')}</div>
      </>);
      break;
    case 'format':
      inside = (<><div className="p">{words(d.title, 'title', 'ptitle')}</div>{words(d.text, 'text', 'tx')}</>);
      break;
    case 'inspiration': {
      const shot = source ? pictureOf(source) : null;
      const times = source ? timesUsual(source.data) : null;
      inside = source ? (<>
        <div className="bk"><b>{source.data.account || 'Source'}</b><span>{times ? `${times}× usual` : PLATFORM_LABEL[source.data.platform as 'instagram'] ?? 'Post'}</span></div>
        {shot && <Shot media={shot} />}
        <div className="bb">
          <span className="hk clamp">{source.data.analysis?.hook || nameOf(source)}</span>
          {d.text && words(d.text, 'text', 'clamp')}
          <button type="button" className="lk" aria-haspopup="dialog" onClick={(e) => watch(source.id, e.currentTarget, d.text, e.currentTarget.closest('.bcard')?.querySelector('.med') ?? e.currentTarget)} onPointerDown={(e) => e.stopPropagation()}>Watch it here</button>
        </div>
      </>) : <div className="bb">This source has been removed.</div>;
      break;
    }
    case 'sheet': {
      inside = sheet ? (<>
        <div className="bk"><b>{LIBRARY_LABEL[sheet.data.kind]}</b><span>Library</span></div>
        <div className="sv4">
          {sheet.data.media.slice(0, 4).map((m) => <div key={m.media}><Shot media={m.media} /><small>{m.view}</small></div>)}
          {sheet.data.media.length === 0 && <div className="miss"><small>no pictures yet</small></div>}
        </div>
        <div className="bb">
          <b>{sheet.data.name}</b>
          {d.text && words(d.text, 'text', '')}
          <button type="button" className="lk" onClick={() => go('library', sheet.id)} onPointerDown={(e) => e.stopPropagation()}>Open sheet</button>
        </div>
      </>) : <div className="bb">This sheet has been removed.</div>;
      break;
    }
    case 'guide':
      inside = (<>
        <div className="bk"><b>{sheet?.data.name ?? 'Brand guidelines'}</b><span>Library</span></div>
        <div className="bb">{words(d.text || sheet?.data.description || '', 'text', 'clamp4')}</div>
      </>);
      break;
    case 'palette':
      inside = (<>
        <div className="bk"><b>{d.title || 'Palette'}</b></div>
        <div className="bb"><div className="sws">{(d.text.match(HEX) ?? []).slice(0, 7).map((c) => <i key={c} style={{ background: c }} title={c} />)}</div>{words(d.text, 'text', 'spec')}</div>
      </>);
      break;
    case 'reference':
      inside = (<>
        {d.media ? <div {...commentMark(commenting, label + ' artwork', undefined, 'spot')}><Shot media={d.media} alt={d.title} /></div> : <div className="med ready nopic">{d.url.replace(/^https?:\/\/(www\.)?/, '')}</div>}
        {words(d.title || 'Reference', 'title', 'rl')}
        {d.url && <a className="rs2" href={d.url} target="_blank" rel="noreferrer noopener" onPointerDown={(e) => e.stopPropagation()}>{d.url.replace(/^https?:\/\/(www\.)?/, '')}</a>}
      </>);
      break;
    case 'link':
      inside = (<>
        <div className="bk"><b>Link</b></div>
        <div className="bb">{words(d.title || d.text || 'A link', 'title', '')}<a href={d.url} target="_blank" rel="noreferrer noopener" onPointerDown={(e) => e.stopPropagation()}>{d.url.replace(/^https?:\/\/(www\.)?/, '')}</a></div>
      </>);
      break;
    case 'sticky':
      inside = (<>
        {words(d.text, 'text', 'tx', 'Write something')}
        <div className="by">{mine ? <>You{!d.sent && <span className="un">unsent</span>}</> : <><span className="ai2"><Icon svg={IC.ai} /></span>Agent{!d.sent && <span className="un">unsent</span>}</>}</div>
      </>);
      break;
    case 'note':
      inside = words(d.text, 'text', 'tx', 'Write something');
      break;
  }
  return (
    <div className={`bitem ${CLASS[d.kind]}${loose && !mine ? ' ai' : ''}${selected ? ' sel' : ''}`} data-bid={item.id} data-ws={ws} data-drag="item" style={style}
      {...commentMark(commenting, label)}>
      {inside}
      <i className="chandle" title="Drag to connect" />
    </div>
  );
}
