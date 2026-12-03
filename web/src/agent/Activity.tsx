// What the agent is doing this second. Typing dots appear only while the model itself is thinking or writing.
import { useEffect, useState } from 'react';

import type { Activity } from '@studio/shared/protocol';
import { span } from '../lib/format.ts';
import { IC, Icon } from '../ui/icons.tsx';

function useNow(every = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

export const Dots = () => <span className="dots" aria-hidden="true"><i /><i /><i /></span>;

export function LiveStatus({ activity, agent }: { activity: Activity; agent: string }) {
  const now = useNow();
  const lasted = now - activity.since;
  const quiet = now - activity.heardAt;
  if (activity.state === 'writing') return <span className="sr" role="status">{agent} is writing</span>;
  if (activity.state === 'thinking') {
    return (
      <div className="typing" role="status">
        <i className="av ai"><Icon svg={IC.ai} /></i>
        <span className="bubble" aria-label={`${agent} is thinking`}><Dots /></span>
        {lasted > 15_000 && <small>Thinking · {span(lasted)}</small>}
        {quiet > 90_000 && <small>Nothing heard for {span(quiet)}. You can wait, or stop and try again.</small>}
      </div>
    );
  }
  return (
    <div className={`live-line ${activity.state}`} role="status">
      <i aria-hidden="true" />
      <span>{activity.label}</span>
      {activity.state !== 'waiting' && lasted > 4000 && <em>{span(lasted)}</em>}
      {activity.state !== 'waiting' && quiet > 90_000 && <small>Nothing heard for {span(quiet)}. You can wait, or stop and try again.</small>}
    </div>
  );
}
