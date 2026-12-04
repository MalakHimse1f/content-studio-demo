// The first step of a campaign: what the person knows. Saving it starts the agent planning.
import { planTask } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { send, useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go, swap } from '../lib/route.ts';
import { failed } from '../shell/Toasts.tsx';
import { BriefForm } from './BriefForm.tsx';

export function NewCampaign({ workspace }: { workspace: Doc<'workspace'> }) {
  const [choice] = useChoice(workspace.id, 'campaign');
  return (
    <div className="doc-in cp">
      <div className="pg-h">
        <div><h1>New campaign</h1><p className="doc-l">Say what you know. The agent plans the pieces from research, and you keep the ones you want.</p></div>
      </div>
      <BriefForm workspace={workspace} saveLabel={choice.provider ? 'Plan it' : 'Save'} onCancel={() => history.length > 1 ? history.back() : go('backlog')}
        onSave={async (brief) => {
          try {
            const made = await op<Doc<'campaign'> & { id: string }>('campaign_save', brief, workspace.id);
            const doc = { id: made.id, kind: 'campaign', workspaceId: workspace.id, data: { ...brief, accountIds: [], thread: '', why: '', captureIds: [], pieces: [], status: 'active', threadId: null, threadAt: '' } } as unknown as Doc<'campaign'>;
            // Back from the campaign returns to where they started, not to an empty form.
            swap('campaign', made.id);
            if (choice.provider) {
              const ask = planTask(doc, workspace.data.name);
              await send(workspace.id, `campaign:${made.id}`, choice, ask);
            }
          } catch (error) {
            failed(error);
          }
        }} />
    </div>
  );
}
