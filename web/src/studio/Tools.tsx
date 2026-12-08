// The floating tool bar under the canvas.
export type Tool = 'sel' | 'stk' | 'note' | 'con' | 'com';

const svg = (inner: string) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

const TOOLS: Array<[Tool, string, string, string]> = [
  ['sel', 'Select', 'V', svg('<path d="M3.5 2.5l9 5-4 1-1.5 4z"/>')],
  ['stk', 'Sticky', 'S', svg('<path d="M3 3h10v6.5L9.5 13H3z"/><path d="M9.5 13V9.5H13"/>')],
  ['note', 'Note', 'T', svg('<path d="M3.5 4h9M8 4v9"/>')],
  ['con', 'Connector', 'L', svg('<path d="M2.5 12.5C5 12.5 5 4 9.5 4h3"/><path d="M10.5 2l2 2-2 2"/>')],
  ['com', 'Comment', 'C', svg('<path d="M8 13.5a5.5 5.5 0 1 0-5.2-3.7L2 13.5l3.6-.9A5.5 5.5 0 0 0 8 13.5z"/>')],
];

type Props = { tool: Tool; adding: boolean; zoom: number; onTool: (t: Tool) => void; onAdd: () => void; onZoom: (factor: number) => void; onFit: () => void };

export function Tools({ tool, adding, zoom, onTool, onAdd, onZoom, onFit }: Props) {
  return (
    <div className="tools" role="toolbar" aria-label="Canvas tools">
      {TOOLS.map(([id, label, key, icon]) => (
        <button type="button" key={id} className={`tl${tool === id ? ' on' : ''}`} onClick={() => onTool(id)} title={`${label} (${key})`} aria-label={label} aria-keyshortcuts={key} aria-pressed={tool === id}>
          <span className="icn" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon }} /><kbd>{key}</kbd>
        </button>
      ))}
      <button type="button" className={`tl${adding ? ' on' : ''}`} onClick={onAdd} title="Add a picture, link or sheet (A)" aria-expanded={adding}>
        <span className="icn" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg('<path d="M8 3v10M3 8h10"/>') }} />Add
      </button>
      <span className="tl-sep" />
      <Zoom zoom={zoom} onZoom={onZoom} onFit={onFit} />
    </div>
  );
}

/** Zoom out, how far, zoom in, and fit: the end of every canvas's tool bar. */
export function Zoom({ zoom, onZoom, onFit }: { zoom: number; onZoom: (factor: number) => void; onFit: () => void }) {
  return (
    <>
      <button type="button" className="tl" onClick={() => onZoom(1 / 1.2)} aria-label="Zoom out">−</button>
      <span className="tl-pct">{Math.round(zoom * 100)}%</span>
      <button type="button" className="tl" onClick={() => onZoom(1.2)} aria-label="Zoom in">+</button>
      <button type="button" className="tl" onClick={onFit} title="Fit (0)">Fit</button>
    </>
  );
}
