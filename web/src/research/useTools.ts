// What this computer can read, asked when the page opens and again after anything changes it.
import { useCallback, useEffect, useState } from 'react';

import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

export type Tools = { video: boolean; frames: boolean; browser: boolean; transcription: 'ready' | 'installing' | 'missing' | 'no_python'; fix: Array<{ what: string; command: string }> };

export function useTools() {
  const [tools, setTools] = useState<Tools | null>(null);
  const [installing, setInstalling] = useState(false);
  const check = useCallback(() => void op<Tools>('research_tools').then(setTools).catch(failed), []);
  useEffect(check, [check]);
  // Someone else may have started the install, so keep looking until it ends.
  useEffect(() => {
    if (tools?.transcription !== 'installing') return;
    const timer = setTimeout(check, 4000);
    return () => clearTimeout(timer);
  }, [tools, check]);
  const install = () => {
    setInstalling(true);
    op<Tools>('transcription_install').then(setTools).catch((e) => { failed(e); check(); }).finally(() => setInstalling(false));
  };
  return { tools, check, install, installing: installing || tools?.transcription === 'installing' };
}
