import { z } from 'zod';

import { captionCue, excerptSettings, productionPreset, soundAsset, soundCue, type Doc } from '@studio/shared/domain';
import { cutSettings, cutState, productionEdits } from '@studio/shared/media';
import { adSoundAllowed, excerptIssues, soundForMedia } from '@studio/shared/production';
import { productionBooksFor, versionOf } from '@studio/shared/playbooks';
import { playableCopy } from '../media/recordings.ts';
import { randomUUID } from 'node:crypto';
import { StoreError } from '../store/store.ts';
import { humanized } from './humanized.ts';
import { defineOp, type Op, type OpContext, workspaceOf } from './registry.ts';

const id = z.string().min(1).max(80);

function editable(ctx: OpContext, versionId: string) {
  const version = ctx.store.get('version', versionId);
  const project = ctx.store.get('project', version.data.projectId);
  const draft = ctx.store.get('draft', version.data.draftId ?? '');
  if (project.data.finalVersionId === version.id) throw new StoreError('conflict', 'Reopen the piece or start a new version to change the edit.');
  if (!draft.data.video || draft.data.video.style === 'motion') throw new StoreError('invalid', 'This edit needs a video made of shots.');
  return { version, draft };
}

function anchor(draft: Doc<'draft'>, shotId: string | null) {
  if (shotId && !draft.data.video?.shots.some((s) => s.id === shotId)) throw new StoreError('invalid', 'Choose a shot in this storyboard.');
}

function changed<T extends { id: string }>(list: T[], entryId: string | undefined, value: Omit<T, 'id'> | null) {
  if (entryId && !list.some((entry) => entry.id === entryId)) throw new StoreError('not_found', 'This item is no longer in the edit.');
  if (!value) return list.filter((entry) => entry.id !== entryId);
  const entry = { ...value, id: entryId ?? 'cue_' + randomUUID() } as T;
  return entryId ? list.map((current) => current.id === entryId ? entry : current) : [...list, entry];
}

export const productionOps: Op[] = [
  defineOp({
    name: 'video_preset', title: 'Choose a production preset',
    description: 'Pins the current revision of an optional production playbook to a storyboard. Use the key of a shipped production preset or a custom Library playbook for this workspace. Use null to work without a preset. Read the playbook with playbook_get and adapt its guidance to the researched format.',
    input: z.object({ draftId: id, key: productionPreset.nullable() }),
    run: (ctx, { draftId, key }) => {
      const draft = ctx.store.get('draft', draftId);
      const project = ctx.store.get('project', draft.data.projectId);
      if (!draft.data.video) throw new StoreError('invalid', 'Choose a preset for a video draft.');
      if (project.data.finalVersionId && ctx.store.find('version', project.data.finalVersionId)?.data.draftId === draftId) {
        throw new StoreError('conflict', 'Reopen the piece to change its production preset.');
      }
      const playbook = key ? productionBooksFor(ctx.store.list('playbook', draft.workspaceId), draft.workspaceId).find((p) => p.key === key) : undefined;
      if (key && !playbook) throw new StoreError('not_found', 'This preset is unavailable in this workspace. Choose a different Library playbook.');
      const preset = playbook && key ? { key, revision: versionOf(playbook), title: playbook.title, purpose: playbook.purpose, body: playbook.body } : null;
      return ctx.store.write(ctx.actor, 'Changed the production preset', (w) => w.update('draft', draftId, { preset }));
    },
  }),
  defineOp({
    name: 'recording_add', title: 'Attach a recording take', personOnly: true,
    description: 'Attaches an uploaded original to a recording request. Keeps it and makes a playable copy. The person chooses the take separately.',
    input: z.object({ draftId: id, shotId: id, media: id, name: z.string().trim().min(1).max(200).optional() }),
    run: async (ctx, input) => {
      const draft = ctx.store.get('draft', input.draftId);
      const request = draft.data.video?.shots.find((s) => s.id === input.shotId)?.recording;
      if (!request) throw new StoreError('not_found', 'This shot no longer asks for a recording.');
      const existing = () => ctx.store.list('recordingTake', draft.workspaceId).find((t) => t.data.draftId === draft.id
        && t.data.shotId === input.shotId && t.data.original === input.media && t.data.kind === request.kind);
      const old = existing();
      if (old) {
        if (request.needsSound && !old.data.hasSound) throw new StoreError('invalid', 'This request needs a recording with an audio track.');
        return old;
      }
      const copy = await playableCopy(ctx.media, ctx.config.workDir, input.media, request.kind, request.needsSound);
      const latest = ctx.store.find('draft', draft.id)?.data.video?.shots.find((s) => s.id === input.shotId)?.recording;
      if (!latest || latest.kind !== request.kind || (latest.needsSound && !copy.hasSound)) {
        throw new StoreError('conflict', 'The recording request changed. Check it before attaching this take.');
      }
      return existing() ?? ctx.store.write(ctx.actor, 'Attached a recording take', (w) => w.create('recordingTake', {
        projectId: draft.data.projectId, draftId: draft.id, shotId: input.shotId, kind: request.kind,
        original: input.media, name: input.name ?? ctx.media.get(input.media).name, ...copy,
      }, { workspaceId: draft.workspaceId }));
    },
  }),
  defineOp({
    name: 'video_excerpt', title: 'Set a source excerpt on a shot',
    description: 'Sets exact in/out seconds in the original source, creator, reference, reuse decision, layout, and the one audible clip. Use source.captureId for a saved video source or source.media for an uploaded original. Omit source to edit an existing excerpt. Use excerpt null to detach. Stacked uses the selected host camera take, with source above. Source layout plays the excerpt full-frame. Only the person can record a reuse decision. Join to export the result.',
    input: z.object({
      versionId: id, shotId: id, excerpt: excerptSettings.nullable(), rev: z.number().int().positive().optional(),
      source: z.union([z.object({ captureId: id }), z.object({ media: id })]).optional(),
    }),
    run: async (ctx, { versionId, shotId, excerpt, source, rev }) => {
      const { version, draft } = editable(ctx, versionId);
      if (rev !== undefined && version.rev !== rev) throw new StoreError('conflict', 'The edit changed. Close this review and reopen it to see the current source.');
      anchor(draft, shotId);
      const prior = version.data.edit.excerpts[shotId];
      if (!excerpt) {
        const excerpts = { ...version.data.edit.excerpts };
        delete excerpts[shotId];
        return ctx.store.write(ctx.actor, 'Detached a source excerpt', (w) => w.update('version', versionId, { edit: { ...version.data.edit, excerpts } }));
      }
      if (draft.data.video!.shots.find((shot) => shot.id === shotId)?.screen) throw new StoreError('invalid', 'Choose a shot without a screen overlay.');
      const capture = source && 'captureId' in source ? ctx.store.get('capture', source.captureId) : null;
      if (capture && capture.workspaceId !== draft.workspaceId) throw new StoreError('invalid', 'Choose a source from this client.');
      const original = source ? ('media' in source ? source.media : capture?.data.video ?? capture?.data.file) : prior?.original;
      if (!original) throw new StoreError('invalid', 'Choose a source with a video file.');
      const captureId = source ? capture?.id ?? null : prior?.captureId ?? null;
      const length = Math.round((excerpt.to - excerpt.from) * 1000);
      if (length < 300 || length > 120000) throw new StoreError('invalid', 'Choose an excerpt from 0.3 to 120 seconds long.');
      if (excerpt.layout === 'source' && excerpt.audio === 'host') throw new StoreError('invalid', 'Choose source sound or mute the clip. Add a voice take separately in Recordings.');
      if (excerpt.rights === 'cleared' && !excerpt.permission) throw new StoreError('invalid', 'Record how reuse was cleared.');
      if (ctx.actor.type !== 'user' && excerpt.rights !== 'unreviewed' && (!prior || original !== prior.original || captureId !== prior.captureId
        || excerpt.rights !== prior.rights || excerpt.permission !== prior.permission || excerpt.creator !== prior.creator
        || excerpt.reference !== prior.reference || excerpt.from < prior.from || excerpt.to > prior.to)) {
        throw new StoreError('invalid', 'Ask the person to review reuse for this excerpt.');
      }
      const picture = prior?.original === original ? prior : await playableCopy(ctx.media, ctx.config.workDir, original, 'camera', false)
        .then((copy) => ({ media: copy.playable, duration: copy.seconds, hasSound: copy.hasSound }));
      if (excerpt.to > picture.duration + 0.001) throw new StoreError('invalid', `Choose an out point within the ${picture.duration.toFixed(3)} s source video.`);
      if (excerpt.audio === 'source' && !picture.hasSound) throw new StoreError('invalid', 'This source has no audio track. Choose a different audio option.');
      const latest = editable(ctx, versionId);
      anchor(latest.draft, shotId);
      if (latest.draft.data.video!.shots.find((shot) => shot.id === shotId)?.screen) throw new StoreError('conflict', 'This shot now has a screen overlay. Choose another shot for the excerpt.');
      if (JSON.stringify(latest.version.data.edit.excerpts[shotId]) !== JSON.stringify(prior)) {
        throw new StoreError('conflict', 'This source excerpt changed while the file was prepared. Open the latest settings and try again.');
      }
      const { media, duration, hasSound } = picture;
      const edit = latest.version.data.edit;
      const saved = { ...excerpt, captureId, original, media, duration, hasSound };
      const excerpts = { ...edit.excerpts, [shotId]: saved };
      const updated = { ...latest.version.data, edit: { ...edit, excerpts } };
      const joined = edit.joined?.excerpts?.[shotId] && cutState(latest.draft.data, updated) === 'current'
        ? { ...edit.joined, excerpts: { ...edit.joined.excerpts, [shotId]: saved } } : edit.joined;
      return ctx.store.write(ctx.actor, 'Saved a source excerpt', (w) => w.update('version', versionId, {
        edit: { ...edit, excerpts, joined },
      }, { rev }));
    },
  }),
  defineOp({
    name: 'sound_asset_save', title: 'Save a sound and its source',
    description: 'Adds a reusable sound from an uploaded audio file, or updates its source, role and licence. Put the original media id in original. Give the creator, URL or local pack in source. Start with rights unreviewed; only the person can clear or restrict a licence.',
    input: z.object({ id: id.optional(), original: id.optional(), workspaceId: id.optional(), sound: soundAsset.omit({ media: true, original: true }) }),
    run: async (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const sounds = () => ctx.store.list('soundAsset', workspaceId);
      const existing = input.id ? ctx.store.get('soundAsset', input.id) : sounds().find((s) => s.data.original === input.original);
      if (existing && existing.workspaceId !== workspaceId) throw new StoreError('invalid', 'That sound belongs to another client.');
      const original = existing?.data.original ?? input.original;
      if (!original) throw new StoreError('invalid', 'Choose a sound file.');
      if (input.sound.rights === 'cleared' && !input.sound.licence.trim()) throw new StoreError('invalid', 'Record the licence or permission before clearing this sound.');
      if (ctx.actor.type !== 'user' && input.sound.rights !== (existing?.data.rights ?? 'unreviewed')) throw new StoreError('invalid', 'Ask the person to review the licence.');
      if (existing && !input.id) return existing;
      const media = existing?.data.media ?? (await playableCopy(ctx.media, ctx.config.workDir, original, 'voice', true)).playable;
      const same = sounds().find((s) => s.data.original === original || s.data.media === media);
      if (same && !input.id) return same;
      const data = { ...input.sound, original, media };
      return ctx.store.write(ctx.actor, 'Saved a sound and its source', (w) => existing
        ? w.update('soundAsset', existing.id, data, { rev: existing.rev })
        : w.create('soundAsset', data, { workspaceId }));
    },
  }),
  defineOp({
    name: 'video_caption', title: 'Save a timed caption',
    description: 'Adds a caption phrase to this version. Use shotId for seconds relative to a shot, or null for seconds from the start of the video. Set motion to hold, fade or pop. Pass id to edit, or id and caption null to remove.',
    input: z.object({ versionId: id, id: id.optional(), caption: captionCue.nullable() }),
    run: (ctx, input) => {
      const { version, draft } = editable(ctx, input.versionId);
      if (input.caption) {
        anchor(draft, input.caption.shotId);
        humanized(ctx, draft.workspaceId!, input.caption.words, version.data.edit.captions.find((c) => c.id === input.id)?.words);
      }
      const captions = changed(version.data.edit.captions, input.id, input.caption);
      return ctx.store.write(ctx.actor, 'Changed a timed caption', (w) => w.update('version', version.id, { edit: { ...version.data.edit, captions } }));
    },
  }),
  defineOp({
    name: 'video_cue', title: 'Save a sound cue',
    description: 'Places a sound from the workspace sound library. Use shotId for a time relative to a shot or null for a time from the start of the video. Set at, optional source from and seconds, and volume from 0 to 1. Pass id to edit, or id and cue null to remove.',
    input: z.object({ versionId: id, id: id.optional(), cue: soundCue.nullable() }),
    run: (ctx, input) => {
      const { version, draft } = editable(ctx, input.versionId);
      if (input.cue) {
        anchor(draft, input.cue.shotId);
        const sounds = ctx.store.list('soundAsset', draft.workspaceId);
        const asset = soundForMedia(sounds, input.cue.media);
        if (!asset) throw new StoreError('invalid', 'Choose a sound from this client’s library.');
        if (asset.data.rights === 'restricted') throw new StoreError('invalid', 'Choose a sound whose licence allows reuse.');
        if (draft.data.preset?.key === 'ad-reel' && !adSoundAllowed(sounds, asset.data.media)) throw new StoreError('invalid', 'Use a light whoosh for a transition in this ad reel.');
        const length = ctx.media.get(asset.data.media).durationSec;
        if (length && input.cue.from >= length) throw new StoreError('invalid', 'Start the cue earlier in the sound.');
      }
      const cues = changed(version.data.edit.cues, input.id, input.cue);
      return ctx.store.write(ctx.actor, 'Changed a sound cue', (w) => w.update('version', version.id, { edit: { ...version.data.edit, cues } }));
    },
  }),
];

export function validateProduction(ctx: Pick<OpContext, 'store' | 'media'>, draft: Doc<'draft'>, version: Doc<'version'>) {
  const issue = excerptIssues(draft.data, version.data, (takeId) => ctx.store.find('recordingTake', takeId)?.data.seconds)[0];
  if (issue) throw new StoreError('invalid', issue.message);
  const edit = version.data.edit;
  const sounds = ctx.store.list('soundAsset', draft.workspaceId);
  const production = productionEdits(draft.data, version.data);
  const effects = [...production.cues.map((c) => c.media),
    ...(draft.data.video?.shots ?? []).flatMap((s) => cutSettings(draft.data, version.data, s.id).sound ?? [])];
  const inputs = [...effects, edit.music, edit.voice, ...Object.values(production.takes).filter((take) => take.kind === 'voice').map((take) => take.media)];
  const restricted = inputs.flatMap((media) => media ? soundForMedia(sounds, media) ?? [] : []).find((s) => s.data.rights === 'restricted');
  if (restricted) throw new StoreError('invalid', `Replace ${restricted.data.name}. Its licence is marked restricted.`);
  if (draft.data.preset?.key !== 'ad-reel') return;
  if (effects.some((m) => !adSoundAllowed(sounds, m))) throw new StoreError('invalid', 'Keep only light whooshes for transitions in this ad reel.');
  if (edit.music && !adSoundAllowed(sounds, edit.music, true)) throw new StoreError('invalid', 'Choose music from the sound library for this ad reel.');
}
