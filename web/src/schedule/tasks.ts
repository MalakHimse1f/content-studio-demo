// What the schedule asks an agent to do, and picking a final, which leads straight into it.
import type { Doc } from '@studio/shared/domain';
import { send, useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { getState } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';

type Checkin = Doc<'checkin'>;

export const findTime = (project: Doc<'project'>) => ({
  label: `Find a time for “${project.data.title}”`,
  text: `Schedule project ${project.id} for me. Read schedule_get, strategy_get (cadence and what each account is for) and the posting plan first. If it is part of a campaign, it goes out on the day the campaign planned for it unless that day can't work; then say why. If nothing here says when this audience is around, look up what is known about posting times for this platform, and be plain about whether your reason rests on something you read, on our own numbers, or on a rule of thumb. Save it with slot_save with a short reason and an after-post plan that suits this format: replying to early comments, anything worth reposting or following with, and a check-in about three days out. Then tell me the time (as slot_save returned it) and why in two sentences, naming any source in a few words, with no list of links.`,
});

export const readScreenshot = (checkin: Checkin, project: Doc<'project'>) => ({
  label: 'Read this screenshot',
  text: `Read the analytics screenshot on check-in ${checkin.id} (media ${checkin.data.screenshot}; look with media_view) for project ${project.id} "${project.data.title}". Report with checkin_read only the numbers you can actually see, exactly as shown. If they can’t be read, report none and say why; don’t run commands to process the file. Give \`expected\` and a verdict only where something was predicted or an earlier confirmed check-in (read kind checkin) gives a fair comparison; otherwise leave them unknown. One to three lessons, each resting on a number there. Then say in one sentence what stands out.`,
});

/** Picks the final, and has a time found for it right then, beside the piece. Whether that time stands or waits for a yes is the workspace’s choice. */
export function useFinal(workspaceId: string, projectId: string) {
  const [choice] = useChoice(workspaceId, `project:${projectId}`);
  return async (ask: { versionId: string | null; timingReviewed?: string } | { draftId: string; draftRev?: number; versionRev?: number }) => {
    try {
      await op('version_final', { projectId, ...ask }, workspaceId);
    } catch (error) {
      return failed(error);
    }
    if ('versionId' in ask && ask.versionId === null) return;
    const { docs } = getState();
    const workspace = docs.get(workspaceId) as Doc<'workspace'> | undefined;
    const project = docs.get(projectId) as Doc<'project'> | undefined;
    const held = [...docs.values()].some((d) => d.kind === 'slot' && (d as Doc<'slot'>).data.projectId === projectId);
    if (!project || !workspace || !choice.provider || held) return;
    await send(workspaceId, `project:${projectId}`, choice, findTime(project)).then(() => toast('Final picked. Finding it a time.')).catch(failed);
  };
}
