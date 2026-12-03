// Putting an insights screenshot on a check-in and having it read, wherever it was pasted or dropped.
import { useEffect, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { send, useChoice } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';
import { readScreenshot } from './tasks.ts';

export function useScreenshot(checkin: Doc<'checkin'>, project: Doc<'project'> | undefined) {
  const ws = checkin.workspaceId!;
  const place = `schedule:${checkin.data.slotId}`;
  const [choice] = useChoice(ws, place);
  const [sending, setSending] = useState(false);
  const ask = (media: string) => send(ws, place, choice, { ...readScreenshot({ ...checkin, data: { ...checkin.data, screenshot: media } }, project!), attachments: [media] });
  const take = async (given: File | null | undefined) => {
    if (!given || !project) return;
    if (!given.type.startsWith('image/')) return failed(new Error('That isn’t a picture.'));
    setSending(true);
    try {
      const info = await upload(given);
      await op('checkin_screenshot', { id: checkin.id, media: info.id }, ws);
      if (choice.provider) await ask(info.id);
    } catch (error) {
      failed(error);
    } finally {
      setSending(false);
    }
  };
  return { take, ask, sending, choice };
}

/** A picture pasted anywhere on the page, outside a text box. Only one thing should be listening. */
export function usePastedPicture(listening: boolean, take: (file: File) => void) {
  useEffect(() => {
    if (!listening) return;
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) return;
      const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (image) { e.preventDefault(); take(image); }
    };
    addEventListener('paste', paste);
    return () => removeEventListener('paste', paste);
  });
}
