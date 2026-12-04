// Text on the canvas that can be changed where it is: double-click, type, then Enter or click away.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CommentText, commentMark } from './commentMode.tsx';

type Props = {
  value: string;
  onSave?: (next: string) => void;
  /** Start editing straight away (a sticky just placed). */
  fresh?: boolean;
  /** Left without writing anything. */
  onEmpty?: () => void;
  lines?: boolean;
  className?: string;
  placeholder?: string;
  comment?: { active: boolean; field: string; label: string; owner?: string; paragraphs?: boolean };
};

export function Editable({ value, onSave, fresh = false, onEmpty, lines = true, className = '', placeholder = '', comment }: Props) {
  const [editing, setEditing] = useState(fresh);
  const box = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  // The new thing can arrive on screen before we hear it was the one just placed.
  useLayoutEffect(() => {
    if (fresh) setEditing(true);
  }, [fresh]);
  // What arrives from elsewhere is shown, but never over words being typed.
  useLayoutEffect(() => {
    if (!editing && box.current && !comment?.active) box.current.textContent = value;
  }, [editing, value, comment?.active]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !editing) return;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  }, [editing]);
  const done = () => {
    if (!editing) return;
    setEditing(false);
    const el = box.current;
    const next = cancelled.current ? value : (el?.innerText ?? '').trim();
    cancelled.current = false;
    if (el) el.textContent = next || value;
    if (!next && !value) return onEmpty?.();
    if (next && next !== value) onSave?.(next);
  };
  const key = (e: KeyboardEvent) => {
    // Send (Ctrl+S) is the canvas's to answer, even mid-sentence.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') return;
    e.stopPropagation();
    if (e.key === 'Escape') cancelled.current = true;
    if (e.key === 'Escape' || (e.key === 'Enter' && (!lines || !e.shiftKey))) {
      e.preventDefault();
      box.current?.blur();
    }
  };
  if (comment?.active && !editing) return (
    <div key="comment" className={'edit ' + className} data-placeholder={placeholder} data-owner={comment.owner}
      {...commentMark(true, comment.label, comment.field)}>
      {comment.paragraphs ? <CommentText active value={value} field={comment.field} label={comment.label} /> : value}
    </div>
  );
  return (
    <div
      key="editable"
      ref={box}
      className={`edit ${className}`}
      contentEditable={editing}
      suppressContentEditableWarning
      data-placeholder={placeholder}
      data-editing={editing || undefined}
      data-owner={comment?.owner}
      {...(comment && commentMark(false, comment.label, comment.field))}
      onDoubleClick={onSave ? (e) => { e.stopPropagation(); setEditing(true); } : undefined}
      onPointerDown={editing ? (e) => e.stopPropagation() : undefined}
      onBlur={done}
      onKeyDown={editing ? key : undefined}
      role={editing ? 'textbox' : undefined}
    />
  );
}
