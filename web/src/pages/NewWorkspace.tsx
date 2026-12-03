import { useEffect } from 'react';
import { createPortal } from 'react-dom';

import { go } from '../lib/route.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { WorkspaceForm } from './WorkspaceForm.tsx';

export function NewWorkspace({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-c" role="dialog" aria-modal="true" aria-labelledby="new-ws">
        <header><h2 id="new-ws">New brand or client</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button></header>
        <WorkspaceForm submit="Create" onDone={() => { onClose(); go('backlog'); }} />
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}
