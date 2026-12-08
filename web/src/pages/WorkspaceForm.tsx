// Whose a brand is: the person's own, or a client's.
export function Kind({ value, onChange }: { value: 'brand' | 'client'; onChange: (v: 'brand' | 'client') => void }) {
  return (
    <div className="chips" role="radiogroup" aria-label="Whose is it">
      {(['brand', 'client'] as const).map((k) => <button type="button" key={k} role="radio" aria-checked={value === k} className={`chip${value === k ? ' on' : ''}`} onClick={() => onChange(k)}>{k === 'brand' ? 'My own brand' : 'A client'}</button>)}
    </div>
  );
}
