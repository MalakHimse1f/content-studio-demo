// Settings: who does the work and with which model, and the backup. One page where there were two.
import { go } from '../lib/route.ts';
import { Agents } from './Agents.tsx';
import { Backup } from './Backup.tsx';

export function Settings({ tab }: { tab: string }) {
  const at = tab === 'backup' ? 'backup' : 'agents';
  return (
    <div className="settings">
      <div className="set-tabs">
        <div className="seg" role="tablist" aria-label="Settings">
          <button type="button" role="tab" aria-selected={at === 'agents'} className={at === 'agents' ? 'on' : ''} onClick={() => go('settings', 'agents')}>Agents and models</button>
          <button type="button" role="tab" aria-selected={at === 'backup'} className={at === 'backup' ? 'on' : ''} onClick={() => go('settings', 'backup')}>Backup</button>
        </div>
      </div>
      {at === 'backup' ? <Backup /> : <Agents />}
    </div>
  );
}
