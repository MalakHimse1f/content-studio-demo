// Real photos to start from, and shots made from a real screen recording on a device someone is using.
// The person adds the recording; an agent finds the photo and has the green-screen clip made (priced first);
// the studio lays the recording over the green on this computer, free, and says where the green was lost.
import { z } from 'zod';

import { DEVICES, REUSE, screenSettings, startPhoto, type Data, type Doc } from '@studio/shared/domain';
import { slotOf } from '@studio/shared/media';
import { REUSE_WORDS, screenNext } from '@studio/shared/screen';
import type { ScreenSettings } from '../media/screen.ts';
import { StoreError } from '../store/store.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { putPlace } from './versions.ts';

const id = z.string().min(1).max(80);
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };
const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const isAgent = (ctx: OpContext) => ctx.actor.type !== 'user';
type Setup = Doc<'screenDemo'>;

const DEVICE_WORDS = { phone: 'a phone', laptop: 'a laptop', desktop: 'a desktop computer' } as const;

function shotOf(ctx: OpContext, draftId: string, shotId: string) {
  const draft = ctx.store.get('draft', draftId);
  const project = ctx.store.get('project', draft.data.projectId);
  const shots = draft.data.video?.shots ?? [];
  const index = shots.findIndex((s) => s.id === shotId);
  if (!draft.data.video || draft.data.video.style === 'motion') throw new StoreError('invalid', 'Only a video made of shots can show a screen recording on a device.');
  if (index < 0) throw new StoreError('invalid', `This draft has no shot "${shotId}". Its shots: ${shots.map((s) => s.id).join(', ')}.`);
  return { draft, project, shot: shots[index]!, number: index + 1 };
}

export const setupOf = (ctx: OpContext, draftId: string, shotId: string, workspaceId: string | null): Setup | null =>
  ctx.store.list('screenDemo', workspaceId).find((d) => d.data.draftId === draftId && d.data.shotId === shotId) ?? null;

/** What a lay was made from, so a change to any of it shows as not laid yet. */
export const inputsOf = (d: Data<'screenDemo'>) => `${d.plate}|${d.recording}|${JSON.stringify(d.settings)}`.slice(0, 200);

const running = (ctx: OpContext, d: Setup) => Boolean(d.data.jobId && ctx.store.find('job', d.data.jobId)?.data.status === 'running');

/** How the shot stands, in words for an agent. */
function describe(ctx: OpContext, d: Setup) {
  const job = d.data.jobId ? ctx.store.find('job', d.data.jobId) : null;
  const photo = d.data.photoId ? ctx.store.find('startPhoto', d.data.photoId) : null;
  return {
    ...brief(d),
    next: screenNext(d.data, { job: job?.data ?? null }),
    ...(photo ? { photo: { id: photo.id, media: photo.data.media, from: photo.data.url, licence: photo.data.licence, mayUse: REUSE_WORDS[photo.data.reuse] } } : {}),
    ...(job?.data.status === 'failed' ? { failed: job.data.error } : {}),
    ...(d.data.report?.lost.length ? { greenLost: d.data.report.lost.map((l) => `${l.from}s to ${l.to}s`), keepTheGoodPart: 'There the recording is laid over the whole screen and fingers vanish behind it. End the shot before it (video_edit) or remake only the rest from the frame before it (playbook video, “Use what you paid for”).' } : {}),
  };
}

/** Starts laying the recording over the green screen, free. The result goes into the shot of the version on the draft. */
export function layNow(ctx: OpContext, setup: Setup): Doc<'job'> {
  const d = setup.data;
  if (!d.recording) throw new StoreError('invalid', 'Add the screen recording first.');
  if (!d.plate) throw new StoreError('invalid', 'The green-screen clip isn’t there yet.');
  if (running(ctx, setup)) throw new StoreError('conflict', 'It is being laid right now.');
  const { draft, project, number } = shotOf(ctx, d.draftId, d.shotId);
  const settings = { ...d.settings, turn: d.settings.turn as ScreenSettings['turn'] };
  const laid = inputsOf(d);
  const system = { ...ctx, actor: { type: 'system' as const } };
  const job = ctx.making.screen(ctx.actor, project.workspaceId!, {
    projectId: project.id, label: `Lay the screen recording on shot ${number}`, targets: draft.data.showing ? [draft.data.showing, d.shotId] : [], plate: d.plate, recording: d.recording, settings,
    then: async ({ media, report, looks }) => {
      // Put in the version on the draft now, unless that is the final one; otherwise it waits here.
      const current = ctx.store.get('draft', draft.id);
      const version = current.data.showing ? ctx.store.find('version', current.data.showing) : null;
      let versionId: string | null = null;
      const fresh = ctx.store.get('project', project.id);
      if (version && fresh.data.finalVersionId !== version.id && !(slotOf(version.data, d.shotId)?.own && slotOf(version.data, d.shotId)?.media)) {
        await putPlace(system, { versionId: version.id, place: d.shotId, media, tool: 'Your screen recording on a generated clip', note: 'Screen recording laid over the green screen', start: d.photoId ?? null });
        versionId = version.id;
      }
      ctx.store.write(system.actor, 'Laid the screen recording', (w) => {
        const now = w.list('screenDemo', project.workspaceId).find((x) => x.id === setup.id);
        if (!now) return;
        w.update('screenDemo', setup.id, { result: media, versionId, looks, laid, status: 'done', error: '', report: { seconds: report.seconds, lost: report.lost, jitter: report.jitter, green: report.green, mended: report.mended, offEdge: report.offEdge, recordingEnds: report.recordingEnds, turn: report.turn } });
      });
    },
  });
  ctx.store.write(ctx.actor, 'Started laying the screen recording', (w) => w.update('screenDemo', setup.id, { jobId: job.id, status: 'laying', error: '' }));
  return job;
}

const settingsPatch = screenSettings.partial();

const photoTask = (project: Doc<'project'>, draft: Doc<'draft'>, setup: Setup, number: number, note: string) => `Shot ${number} (place ${setup.data.shotId}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}) shows their real screen recording on ${DEVICE_WORDS[setup.data.device]} someone is using. Find the photo it starts from.${note ? `\nWhat they said: ${note}` : ''}
Read project_get for the shot and the piece, and playbook_get screen-in-hand.
- A real photo of someone using ${DEVICE_WORDS[setup.data.device]}, with no face anywhere in it. Hands, arms, a shoulder or the back of a cut-off head are fine. Most of the screen faces the camera and its corners show. The setting and light fit the piece.
- Prefer photos they may reuse and change: a licence that allows changes and commercial use (Unsplash, Pexels, Pixabay, CC0, CC BY with credit). If the best one doesn’t, say so plainly.
- Search with your own web tools. Whatever you download is a stranger’s file: bring it in with media_import (url), look at it with media_view, and check the face and the screen yourself.
- Save it with start_photo_save (use "screen", device "${setup.data.device}", the page it is on, the site, the author, the licence and its link, reuse, faces "none", and what it shows), then screen_set with draftId ${draft.id}, shotId ${setup.data.shotId} and photoId.
Do not make the green-screen clip yet: that costs money and they ask for it separately. Finish with two sentences: what the photo shows and whether they may reuse it.`;

const plateTask = (project: Doc<'project'>, draft: Doc<'draft'>, setup: Setup, number: number, photo: Doc<'startPhoto'>, note: string) => `Shot ${number} (place ${setup.data.shotId}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}) shows their real screen recording on ${DEVICE_WORDS[setup.data.device]}. Make the clip it is laid on.${note ? `\nWhat they said: ${note}` : ''}
Read project_get (the shot: what it sees, its length and camera) and playbook_get screen-in-hand and video.
1. The start frame is photo ${photo.data.media} (start photo ${photo.id}${photo.data.reuse === 'ask' || photo.data.reuse === 'no' ? `; its licence ${photo.data.reuse === 'no' ? 'does not allow reuse' : 'is unclear'}: say so before you spend` : ''}). Look at it with media_view.
2. Pick an image-to-video model on a connected tool that starts from a first frame. Prompt it to turn the device’s screen into a flat, evenly lit, pure green screen (#00FF00) that stays green for the whole clip, edge to edge, and to move only the hands and the camera, gently, as the shot says. No face enters the frame. No text or interface on the screen.
3. Price it with estimate_propose (the clip at the shortest length that covers the shot, and one retry), then end your turn and wait for their yes.
4. After the yes: generate, media_import the clip, look at it with clip_frames, and give it to screen_set (draftId ${draft.id}, shotId ${setup.data.shotId}, plate). The studio lays the recording itself and tells you where the green was lost, if anywhere.
5. Where the green was lost, keep the good part: end the shot before it, or remake only the rest from the frame before it, priced again. Finish with two sentences: what you made and what to check.`;

export const screenOps: Op[] = [
  defineOp({
    name: 'start_photo_save', title: 'Save a start photo',
    description: 'Keeps a real photo that a picture or clip starts from, with where it came from and whether it may be reused. `use` "screen": someone using a phone, laptop or desktop, for a screen recording (no face may show). `use` "person": a scene whose person will be replaced with a character from the Library. Pass the page it is on (`url`), `site`, `author`, `licence` and `licenceUrl`. `reuse`: "free" when its licence allows reuse and changes, "ask" when that is not clear, "no" when it does not. Only the person can mark a photo as their own ("own").',
    input: z.object({
      workspaceId: id.optional(), id: id.optional(), media: id, use: startPhoto.shape.use, device: z.enum(DEVICES).optional(), scene: z.string().max(600).optional(),
      url: z.string().max(1000).optional(), site: z.string().max(120).optional(), author: z.string().max(160).optional(), licence: z.string().max(200).optional(), licenceUrl: z.string().max(1000).optional(),
      reuse: z.enum(REUSE), faces: z.enum(['none', 'some']).default('none'), note: z.string().max(400).optional(),
    }),
    run: (ctx, input) => {
      const { id: photoId, workspaceId, ...given } = input;
      const file = ctx.media.get(given.media);
      if (!file.mime.startsWith('image/') || file.mime === 'image/svg+xml') throw new StoreError('invalid', 'A start photo has to be a photo (JPEG, PNG or WebP).');
      if (given.use === 'screen' && given.faces === 'some') throw new StoreError('invalid', 'Nobody’s face may show in a photo for a screen recording. Find one without a face.');
      if (given.reuse === 'own' && isAgent(ctx)) throw new StoreError('invalid', 'Only they can say a photo is their own. Say where it came from instead.');
      if (given.reuse !== 'own' && !given.url?.trim()) throw new StoreError('invalid', 'Say where it came from: the page it is on (`url`).');
      if (given.reuse !== 'own' && !given.licence?.trim()) throw new StoreError('invalid', 'Say under what licence it may be used. If you can’t tell, pass reuse "ask" and licence "not stated".');
      const ws = photoId ? ctx.store.get('startPhoto', photoId).workspaceId : workspaceOf(ctx, workspaceId);
      return ctx.store.write(ctx.actor, photoId ? 'Changed a start photo' : 'Saved a start photo', (w) => {
        const doc = photoId ? w.update('startPhoto', photoId, given as never) : w.create('startPhoto', given, { workspaceId: ws });
        return { ...brief(doc), mayUse: REUSE_WORDS[doc.data.reuse] };
      });
    },
  }),
  defineOp({
    name: 'start_photos_list', title: 'List start photos', readOnly: true,
    description: 'Real photos kept to start pictures and clips from, with their source and licence.',
    input: z.object({ workspaceId: id.optional(), use: startPhoto.shape.use.optional() }),
    run: (ctx, input) => ctx.store.list('startPhoto', workspaceOf(ctx, input.workspaceId)).filter((p) => !input.use || p.data.use === input.use).map((p) => ({ ...brief(p), mayUse: REUSE_WORDS[p.data.reuse] })),
  }),
  defineOp({
    name: 'start_photo_remove', title: 'Remove a start photo', guarded: true, description: 'Removes a start photo that is no longer wanted. Pictures already made from it keep it.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a start photo', (w) => (w.get('startPhoto', input.id), w.remove(input.id), { removed: input.id })),
  }),
  defineOp({
    name: 'screen_get', title: 'See a screen-recording shot', readOnly: true,
    description: 'How each shot that shows a real screen recording on a device stands, and what it needs next. Pass draftId (and shotId for one).',
    input: z.object({ draftId: id, shotId: id.optional() }),
    run: (ctx, input) => {
      const draft = ctx.store.get('draft', input.draftId);
      return ctx.store.list('screenDemo', draft.workspaceId).filter((d) => d.data.draftId === draft.id && (!input.shotId || d.data.shotId === input.shotId)).map((d) => describe(ctx, d));
    },
  }),
  defineOp({
    name: 'screen_set', title: 'Set up a screen-recording shot',
    description: 'Makes a shot show a real screen recording on a device someone is using, or changes what it is made from: `device` (phone, laptop, desktop), the person’s `recording`, the start photo (`photoId`, from start_photo_save, use "screen"), the green-screen clip (`plate`), and how it is laid (`settings`). Once there is a recording and a clip, the studio lays one over the other, free, and puts the result in the shot. `off` makes it an ordinary shot again.',
    input: z.object({
      draftId: id, shotId: id, device: z.enum(DEVICES).optional(), recording: id.nullable().optional(), photoId: id.nullable().optional(), plate: id.nullable().optional(),
      settings: settingsPatch.optional(), off: z.boolean().optional(),
    }),
    run: (ctx, input) => {
      const { draft, project, shot } = shotOf(ctx, input.draftId, input.shotId);
      const existing = setupOf(ctx, draft.id, shot.id, project.workspaceId);
      if (input.off) {
        return ctx.store.write(ctx.actor, 'Made it an ordinary shot', (w) => {
          if (existing) w.remove(existing.id);
          w.update('draft', draft.id, { video: { ...draft.data.video!, shots: draft.data.video!.shots.map((s) => (s.id === shot.id ? { ...s, screen: '' as const } : s)) } });
          return { off: shot.id };
        });
      }
      for (const file of [input.recording, input.plate]) if (file && !ctx.media.get(file).mime.startsWith('video/')) throw new StoreError('invalid', `${ctx.media.get(file).name} is not a video.`);
      if (input.recording !== undefined && isAgent(ctx) && existing?.data.recording && input.recording !== existing.data.recording) throw new StoreError('conflict', 'The screen recording is theirs. Leave it, or ask them to change it.');
      if (input.photoId) {
        const photo = ctx.store.get('startPhoto', input.photoId);
        if (photo.workspaceId !== project.workspaceId) throw new StoreError('invalid', 'That photo belongs to another client.');
        if (photo.data.use !== 'screen') throw new StoreError('invalid', 'That photo was kept for swapping in a character. Save a photo of someone using the device with use "screen".');
        if (photo.data.faces !== 'none') throw new StoreError('invalid', 'Nobody’s face may show in that photo.');
      }
      const device = input.device ?? existing?.data.device ?? (shot.screen || null);
      if (!device) throw new StoreError('invalid', 'Say which device: phone, laptop or desktop.');
      const { draftId: _d, shotId: _s, off: _o, settings, ...given } = input;
      const said = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined));
      if (input.plate !== undefined) said.plateBy = input.plate ? (isAgent(ctx) ? 'agent' : 'you') : '';
      const saved = ctx.store.write(ctx.actor, existing ? 'Changed a screen-recording shot' : 'Made a shot show a screen recording', (w) => {
        const now = existing ? w.list('screenDemo', project.workspaceId).find((d) => d.id === existing.id)! : null;
        const merged = { ...(now?.data.settings ?? {}), ...Object.fromEntries(Object.entries(settings ?? {}).filter(([, v]) => v !== undefined)) };
        const doc = now
          ? w.update('screenDemo', now.id, { ...said, device, settings: screenSettings.parse(merged) } as never)
          : w.create('screenDemo', { projectId: project.id, draftId: draft.id, shotId: shot.id, ...said, device, settings: screenSettings.parse(merged) }, { workspaceId: project.workspaceId });
        if (shot.screen !== device) w.update('draft', draft.id, { video: { ...draft.data.video!, shots: draft.data.video!.shots.map((s) => (s.id === shot.id ? { ...s, screen: device } : s)) } });
        return doc;
      });
      // Both halves are here and something changed: lay it, free.
      let laying: string | null = null;
      if (saved.data.recording && saved.data.plate && saved.data.laid !== inputsOf(saved.data) && !running(ctx, saved)) laying = layNow(ctx, saved).id;
      return { ...describe(ctx, ctx.store.get('screenDemo', saved.id)), ...(laying ? { laying, note: 'The studio is laying the recording over the green screen. job_wait to see it, then check the frames.' } : {}) };
    },
  }),
  defineOp({
    name: 'screen_lay', title: 'Lay the screen recording again',
    description: 'Lays the recording over the green-screen clip again, free, after changing how: `key` (0–1, how readily a colour counts as green), `grow` (pixels to grow the screen edge by), `light` (0–1, how much the screen takes the light on the green), `soft` (0–2), `grain` (0–10), `turn` (quarter turns, or null to work it out), `from` (seconds into the recording to start). Returns the job; job_wait, then look at the frames.',
    input: z.object({ draftId: id, shotId: id, settings: settingsPatch.optional() }),
    run: async (ctx, input) => {
      const { draft, project } = shotOf(ctx, input.draftId, input.shotId);
      const setup = setupOf(ctx, draft.id, input.shotId, project.workspaceId);
      if (!setup) throw new StoreError('invalid', 'That shot doesn’t show a screen recording. screen_set makes it one.');
      if (running(ctx, setup)) throw new StoreError('conflict', 'It is being laid right now.');
      const changed = input.settings ? ctx.store.write(ctx.actor, 'Changed how the recording is laid', (w) =>
        w.update('screenDemo', setup.id, { settings: screenSettings.parse({ ...setup.data.settings, ...Object.fromEntries(Object.entries(input.settings!).filter(([, v]) => v !== undefined)) }) })) : setup;
      const job = layNow(ctx, changed);
      if (!isAgent(ctx)) return { jobId: job.id };
      const done = await ctx.making.wait(job.id, 40_000);
      return { jobId: job.id, status: done.data.status, ...(done.data.status === 'done' ? { images: done.data.looks, issues: done.data.issues } : done.data.status === 'failed' ? { error: done.data.error } : { next: 'Still laying: job_wait.' }) };
    },
  }),
  defineOp({
    name: 'screen_ask', title: 'Ask an agent for a screen-recording shot', personOnly: true,
    description: 'Has an agent find the start photo (`step` "photo") or make the green-screen clip from it (`step` "plate", priced for approval first).',
    input: z.object({ draftId: id, shotId: id, step: z.enum(['photo', 'plate']), note: z.string().max(600).default(''), ...choice }),
    run: (ctx, input) => {
      const { draft, project, number } = shotOf(ctx, input.draftId, input.shotId);
      const setup = setupOf(ctx, draft.id, input.shotId, project.workspaceId);
      if (!setup) throw new StoreError('invalid', 'Choose the device first.');
      const photo = setup.data.photoId ? ctx.store.find('startPhoto', setup.data.photoId) : null;
      if (input.step === 'plate' && !photo) throw new StoreError('invalid', 'Find the photo first: the clip starts from it.');
      const note = input.note.trim();
      const label = input.step === 'photo'
        ? `Find a photo of someone using ${DEVICE_WORDS[setup.data.device]}, no face, for shot ${number}`
        : `Make the green-screen clip for shot ${number}`;
      return ctx.agents.send({
        workspaceId: project.workspaceId, place: `project:${project.id}`, label: note ? `${label}: ${note}`.slice(0, 200) : label,
        text: input.step === 'photo' ? photoTask(project, draft, setup, number, note) : plateTask(project, draft, setup, number, photo!, note),
        attachments: [], provider: input.provider, model: input.model, effort: input.effort,
      });
    },
  }),
];
