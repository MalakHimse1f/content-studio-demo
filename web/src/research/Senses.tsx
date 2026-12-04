// How a video moves and sounds, as the studio measured it: the same reading the agents get, drawn on one timeline.
import type { CSSProperties } from 'react';

import type { Doc } from '@studio/shared/domain';
import { stamp } from './format.ts';

type Capture = Doc<'capture'>['data'];

const W = 1000;
const LANE = 40;
const BAND = 12;
const GAP = 6;
const MOVE_Y = BAND + GAP;
const SOUND_Y = MOVE_Y + LANE + GAP;
const H = SOUND_Y + LANE;
/** Loudness is drawn from near silence (-60 dB) up to full scale. */
const FLOOR = -60;

const label: CSSProperties = { font: '400 10.5px var(--mono)', color: 'var(--t3)', lineHeight: `${LANE}px`, height: LANE };
const pictureStyle: CSSProperties = { display: 'block', width: '100%', borderRadius: 9, background: 'var(--f2)' };

/** Short videos need tenths of a second; longer ones read as minutes. */
export const when = (t: number, length: number) => (length < 90 ? `${Math.round(t * 10) / 10}s` : stamp(t));

export const shotWords = (shot: NonNullable<Capture['motion']>['shots'][number], length: number) => {
  const moves = shot.moves.map((m) => `${m.camera} ${when(m.from, length)} to ${when(m.to, length)}`);
  const inside = shot.inside === 'still' ? 'little moves in the frame' : shot.inside === 'some' ? 'some movement in the frame' : 'a lot moves in the frame';
  return [`camera ${shot.camera}`, ...moves, inside].join(', ');
};

export function Senses({ source, seek }: { source: Doc<'capture'>; seek?: (t: number) => void }) {
  const c = source.data;
  const m = c.motion;
  const h = c.sound;
  if (!m && !h && !c.track) return null;
  const length = c.durationSec ?? Math.max((m?.change.length ?? 0) * (m?.step ?? 0.5), (h?.loudness.length ?? 0) * (h?.step ?? 0.5), 1);
  const x = (t: number) => (Math.min(Math.max(t, 0), length) / length) * W;
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    seek?.(((e.clientX - box.left) / box.width) * length);
  };
  const loud = h?.loudness.map((db, i) => {
    const y = SOUND_Y + LANE - (Math.max(0, db - FLOOR) / -FLOOR) * LANE;
    return `${x(i * h.step).toFixed(1)},${y.toFixed(1)} ${x((i + 1) * h.step).toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const moving = m?.shots.filter((s) => s.camera !== 'still' || s.moves.length || s.inside === 'lots') ?? [];
  const facts: Array<[string, string]> = [];
  if (m) facts.push(['Camera', moving.length ? moving.slice(0, 12).map((s) => `${when(s.from, length)} to ${when(s.to, length)}: ${shotWords(s, length)}`).join('. ') : 'Still, with little moving in the frame']);
  if (h) facts.push(['Beat', h.pulse ? `Steady near ${h.pulse.bpm} BPM` : 'No steady beat']);
  if (h?.cutsOnHits) facts.push(['Cuts on a hit', `${h.cutsOnHits.on} of ${h.cutsOnHits.of}`]);
  if (h && h.quiet.length) facts.push(['Quiet', h.quiet.slice(0, 8).map((q) => `${when(q.from, length)} to ${when(q.to, length)}`).join(', ')]);
  if (c.track) facts.push(['Named sound', [c.track.title, c.track.artist].filter(Boolean).join(' · ')]);

  return (
    <section className="sec">
      <h2>How it moves and sounds</h2>
      {(m || h) && (
        <div style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr)', columnGap: 10, marginTop: 4 }}>
          <div style={{ paddingTop: MOVE_Y }}>
            {m && <div style={label}>movement</div>}
            {h && <div style={{ ...label, marginTop: m ? GAP : LANE + GAP }}>sound</div>}
          </div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Movement and sound over time, with the cuts"
            style={{ width: '100%', height: H * 1.4, cursor: seek ? 'pointer' : 'default', display: 'block' }}
            onClick={pick}
          >
            {m?.shots.map((s, i) => (
              <rect key={i} x={x(s.from)} y={0} width={Math.max(1, x(s.to) - x(s.from) - 2)} height={BAND} rx={2} fill={i % 2 ? 'var(--hair)' : 'var(--f2)'}>
                <title>{`${when(s.from, length)} to ${when(s.to, length)}: ${shotWords(s, length)}`}</title>
              </rect>
            ))}
            {m?.shots.flatMap((s) => s.moves).map((mv, i) => (
              <rect key={`m${i}`} x={x(mv.from)} y={BAND - 3} width={Math.max(2, x(mv.to) - x(mv.from))} height={3} fill="var(--t2)"><title>{`${mv.camera} ${when(mv.from, length)} to ${when(mv.to, length)}`}</title></rect>
            ))}
            {m?.change.map((v, i) => v > 0 && (
              <rect key={`c${i}`} x={x(i * m.step)} y={MOVE_Y + LANE - (v / 100) * LANE} width={Math.max(1, x(m.step) - 1)} height={(v / 100) * LANE} fill="var(--t3)" opacity={0.55} />
            ))}
            {loud && <polygon points={`${x(0)},${SOUND_Y + LANE} ${loud} ${x(h!.loudness.length * h!.step)},${SOUND_Y + LANE}`} fill="var(--t3)" opacity={0.35} />}
            {h?.hits.filter((t) => t.strength >= 40).map((t, i) => (
              <line key={`h${i}`} x1={x(t.t)} x2={x(t.t)} y1={SOUND_Y + LANE} y2={SOUND_Y + LANE - (t.strength / 100) * LANE} stroke="currentColor" strokeWidth={1.5} opacity={0.7} vectorEffect="non-scaling-stroke">
                <title>{`${t.pitch} hit at ${when(t.t, length)}`}</title>
              </line>
            ))}
            {c.cuts.map((t) => <line key={`k${t}`} x1={x(t)} x2={x(t)} y1={0} y2={H} stroke="var(--t2)" strokeWidth={1} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />)}
          </svg>
          <span />
          <div style={{ display: 'flex', justifyContent: 'space-between', font: '400 10.5px var(--mono)', color: 'var(--t3)', marginTop: 4 }}>
            <span>0s</span><span>{when(length, length)}</span>
          </div>
        </div>
      )}
      {facts.length > 0 && <dl className="facts2" style={{ marginTop: 12 }}>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {(m?.trails || h?.picture) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 12, marginTop: 14 }}>
          {m?.trails && <a href={`/media/${m.trails}`} target="_blank" rel="noreferrer"><img src={`/media/${m.trails}`} alt="The frames with half a second laid over each, so what moved leaves a trail" loading="lazy" style={pictureStyle} /></a>}
          {h?.picture && <a href={`/media/${h.picture}`} target="_blank" rel="noreferrer"><img src={`/media/${h.picture}`} alt="The sound: time left to right, pitch low to high, brighter is louder" loading="lazy" style={pictureStyle} /></a>}
        </div>
      )}
      <p className="limit" style={{ marginTop: 10 }}>Measured from the file. It shows how things move and sound, never what they are.</p>
    </section>
  );
}
