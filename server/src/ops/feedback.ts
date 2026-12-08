// Feedback on a piece. A comment is saved and waits: saving never starts work and never spends an agent turn. One
// press of Act takes every waiting comment into a round. The round is one planning turn, in which the agent says
// which steps to do again and for which comments, then each of those steps is done again once with its comments.
// Every comment is closed with an outcome: done, or no change with the reason. Stop ends the round and leaves the
// comments saved.
import { z } from 'zod';

import { comment, id, type Data, type Doc } from '@studio/shared/domain';
import { pieceName, viewsOf, workflowsFor } from '@studio/shared/workflows';
import { sameMaking } from '../workflows/runner.ts';
import type { AgentManager } from '../agents/manager.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import type { Runner } from '../workflows/runner.ts';
import { humanized } from './humanized.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';
import { commentRequest } from './studio.ts';

type Round = Data<'project'>['rounds'][number];
const SYSTEM = { type: 'system' as const };
const VIEW_NAME = { board: 'Board', drafts: 'Drafts', edit: 'Edit', final: 'Final' } as const;
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(120).optional(), effort: z.string().max(40).optional() };

const commentsOf = (store: Store, project: Doc<'project'>) => store.list('comment', project.workspaceId).filter((c) => c.data.projectId === project.id);
const lastWords = (c: Doc<'comment'>) => c.data.messages.findLast((m) => m.by === 'user')?.text ?? '';
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The steps of how this piece is made that an agent can do again, with the view each shows under. */
function stepsOf(store: Store, project: Doc<'project'>) {
  const run = project.data.runId ? store.find('workflowRun', project.data.runId) : null;
  const key = project.data.workflowKey;
  // The piece's own run while it is still how the piece is made, else its format's workflow as the brand has it.
  const steps = run && sameMaking(run.data.workflowKey, project) ? run.data.steps : workflowsFor(store.list('workflow', project.workspaceId), project.workspaceId).find((w) => w.key === key)?.steps ?? [];
  const views = viewsOf(steps);
  return steps.map((s, i) => ({ step: s, n: i + 1, view: views[s.id] ?? 'edit' }));
}

/** The board changes not yet handed to an agent: the person's own stickies, notes and lines. */
function boardChanges(store: Store, project: Doc<'project'>) {
  const items = store.list('boardItem', project.workspaceId).filter((i) => i.data.projectId === project.id && !i.data.sent && (i.data.author === 'user' || i.data.edited)
    && (i.data.title.trim() || i.data.text.trim() || i.data.url || i.data.media || i.data.refId));
  const lines = store.list('connector', project.workspaceId).filter((c) => c.data.projectId === project.id && c.data.author === 'user' && !c.data.sent);
  return { items, lines };
}

const openRound = (project: Doc<'project'>) => project.data.rounds.find((r) => r.status === 'acting') ?? null;

function setRound(store: Store, projectId: string, n: number, summary: string, change: (round: Round) => void): Doc<'project'> {
  return store.write(SYSTEM, summary, (w) => w.update('project', projectId, (data) => {
    const round = data.rounds.find((r) => r.n === n);
    if (round) change(round);
    return data;
  }));
}

/** One comment as the agent is told it: where it is, the words, and what acting on it involves. */
function told(ctx: OpContext, project: Doc<'project'>, c: Doc<'comment'>, n: number): string {
  const where = c.data.view ? `on ${VIEW_NAME[c.data.view]}` : '';
  if (c.data.stepId) return `${n}. Comment ${c.id}, asking for the step ${c.data.stepId} to be done again: "${lastWords(c)}"`;
  let task = '';
  try {
    task = commentRequest(ctx, { projectId: project.id, commentId: c.id, about: c.data.about ?? '', text: lastWords(c) }).task;
  } catch {
    task = `A comment (${c.id}) on ${c.data.about || 'the piece'}: "${lastWords(c)}"`;
  }
  // The guidance a single comment used to carry ends by asking for a reply: here every comment is closed with comment_outcome.
  return `${n}. ${where ? `(${where}) ` : ''}${task.replace(/\bcomment_reply\b/g, 'comment_outcome')}`;
}

const CLOSE = 'Close every comment you were given with comment_outcome: outcome "done" with what changed and where to see it, or "no-change" with your reason in one or two sentences. Leave none open.';

/** Closes a round once every comment it took has an outcome, or its steps are over and nothing is waiting on a price. */
function settleRound(store: Store, projectId: string, n: number, force = false): void {
  const project = store.find('project', projectId);
  const round = project?.data.rounds.find((r) => r.n === n);
  if (!project || !round || round.status !== 'acting') return;
  const taken = commentsOf(store, project).filter((c) => round.commentIds.includes(c.id));
  const open = taken.filter((c) => c.data.state === 'acting');
  const stepsOver = round.planned && round.steps.every((s) => s.status === 'done' || s.status === 'failed');
  if (open.length && !force) {
    if (!stepsOver) return;
    // Free work is done and a price waits for a yes: the comments stay with the round until it is answered.
    const priced = store.list('estimate', project.workspaceId).some((e) => e.data.projectId === project.id && e.data.status === 'waiting');
    if (priced) return;
  }
  store.write(SYSTEM, 'Finished acting on the comments', (w) => {
    for (const c of open) w.update('comment', c.id, { state: 'done', outcome: 'no-change', outcomeNote: 'The agent finished without saying what happened to this one. Ask again if it still matters.' });
    w.update('project', project.id, (data) => {
      const r = data.rounds.find((x) => x.n === n)!;
      const all = taken.map((c) => (open.includes(c) ? 'no-change' : c.data.outcome));
      const done = all.filter((o) => o === 'done').length;
      r.status = 'done';
      r.endedAt = now();
      r.summary = `${done} done, ${all.length - done} no change.${r.steps.length ? ` ${r.steps.map((s) => s.title || s.stepId).join(' and ')} ran once.` : ''}`.slice(0, 600);
      return data;
    });
  });
}

/** Does the next step a round planned, or closes the round when none is left. */
function nextStep(deps: { store: Store; runner: Runner }, projectId: string, n: number): void {
  const { store, runner } = deps;
  const project = store.find('project', projectId);
  const round = project?.data.rounds.find((r) => r.n === n);
  if (!project || !round || round.status !== 'acting' || round.steps.some((s) => s.status === 'running')) return;
  const next = round.steps.find((s) => s.status === 'todo');
  if (!next) return settleRound(store, projectId, n);
  const taken = commentsOf(store, project).filter((c) => next.commentIds.includes(c.id) && c.data.state === 'acting');
  if (!taken.length) {
    setRound(store, projectId, n, 'Passed over a step', (r) => { r.steps.find((s) => s.stepId === next.stepId)!.status = 'done'; });
    return nextStep(deps, projectId, n);
  }
  const words = [
    `You are doing this step again because of ${counted(taken.length, 'comment')} from the person. Do not start it over: change only what the comments ask for and keep everything else as it is.${next.brief ? ` The plan: ${next.brief}` : ''}`,
    ...taken.map((c, i) => `${i + 1}. Comment ${c.id}${c.data.about ? ` on ${c.data.about}` : ''}${c.data.view ? ` (${VIEW_NAME[c.data.view]})` : ''}: "${lastWords(c)}"`),
    'Anything that costs money: do the free work first, then propose the estimate and wait for their yes.',
    CLOSE,
  ].join('\n');
  setRound(store, projectId, n, `Doing “${next.title || next.stepId}” again`, (r) => { r.steps.find((s) => s.stepId === next.stepId)!.status = 'running'; });
  try {
    const thread = round.messageId ? store.find('message', round.messageId) : null;
    const use = thread?.data.use;
    runner.again(project, next.stepId, words, { label: `Act on ${counted(taken.length, 'comment')}: ${next.title || next.stepId}`, choice: use?.provider ? { provider: use.provider, model: use.model, effort: use.effort } as never : undefined });
  } catch (error) {
    console.error('[feedback]', error);
    setRound(store, projectId, n, 'A step could not be done again', (r) => { r.steps.find((s) => s.stepId === next.stepId)!.status = 'failed'; });
    nextStep(deps, projectId, n);
  }
}

/** Listens for the planning turn and each step ending, and moves the round on. */
export function attachFeedback(deps: { store: Store; agents: AgentManager; runner: Runner }): () => void {
  const { store, agents, runner } = deps;
  const offTurn = agents.onTurnEnd((end) => {
    if (!end.workspaceId) return;
    for (const project of store.list('project', end.workspaceId)) {
      const round = openRound(project);
      if (!round || round.messageId !== end.messageId) continue;
      try {
        if (end.how !== 'done') {
          // The planning turn was stopped or failed: nothing was changed, and the comments wait again.
          release(store, project, round.n, end.how === 'stopped' ? 'Stopped. Your comments are saved.' : 'The agent could not plan this round. Your comments are saved.');
        } else {
          if (!round.planned) setRound(store, project.id, round.n, 'Planned nothing to do again', (r) => { r.planned = true; });
          nextStep(deps, project.id, round.n);
        }
      } catch (error) {
        console.error('[feedback]', error);
      }
    }
  });
  const offStep = runner.onSettled((run, step, how) => {
    const projectId = run.data.target.projectId;
    const project = projectId ? store.find('project', projectId) : null;
    const round = project ? openRound(project) : null;
    const mine = round?.steps.find((s) => s.stepId === step.id && s.status === 'running');
    if (!project || !round || !mine) return;
    try {
      setRound(store, project.id, round.n, 'A step was done again', (r) => { r.steps.find((s) => s.stepId === step.id)!.status = how === 'done' ? 'done' : 'failed'; });
      if (how === 'stopped') return release(store, project, round.n, 'Stopped. Your comments are saved.');
      nextStep(deps, project.id, round.n);
    } catch (error) {
      console.error('[feedback]', error);
    }
  });
  return () => { offTurn(); offStep(); };
}

/** Ends a round without an outcome: comments not yet closed wait again. */
function release(store: Store, project: Doc<'project'>, n: number, summary: string): void {
  const round = project.data.rounds.find((r) => r.n === n);
  if (!round || round.status !== 'acting') return;
  store.write(SYSTEM, 'Stopped acting on the comments', (w) => {
    for (const c of commentsOf(store, project)) if (round.commentIds.includes(c.id) && c.data.state === 'acting') w.update('comment', c.id, { state: 'pending', round: null });
    w.update('project', project.id, (data) => {
      const r = data.rounds.find((x) => x.n === n)!;
      r.status = 'stopped';
      r.endedAt = now();
      r.summary = summary;
      for (const s of r.steps) if (s.status === 'running' || s.status === 'todo') s.status = 'failed';
      return data;
    });
  });
}

const brief = (c: Doc<'comment'>) => ({ id: c.id, rev: c.rev, ...c.data });

export const feedbackOps: Op[] = [
  defineOp({
    name: 'comment_save', title: 'Save a comment', personOnly: true,
    description: 'Saves a comment on something in a piece. It waits with the others: nothing starts until the person presses Act. With `commentId`, changes the words of a comment still waiting, or adds to one already closed, which then waits again.',
    input: z.object({
      projectId: id, commentId: id.optional(), anchor: comment.shape.anchor.optional(), about: z.string().max(200).default(''), text: z.string().min(1).max(2000),
      view: z.enum(['board', 'drafts', 'edit', 'final']).optional(), stepId: z.string().max(60).optional(),
    }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const words = input.text.trim();
      if (!words) throw new StoreError('invalid', 'Write a comment first.');
      const current = input.commentId ? ctx.store.get('comment', input.commentId) : null;
      if (current && current.data.projectId !== project.id) throw new StoreError('invalid', 'That comment belongs to another piece.');
      if (current?.data.state === 'acting') throw new StoreError('conflict', 'This comment is being acted on. Add another one: it waits for the next round.');
      let anchor = current?.data.anchor ?? input.anchor;
      if (!anchor && input.stepId) {
        const at = stepsOf(ctx.store, project).find((s) => s.step.id === input.stepId);
        if (!at) throw new StoreError('not_found', `There is no step called ${input.stepId} in how this piece is made.`);
        anchor = comment.shape.anchor.parse({ kind: 'project', stage: at.view });
      }
      if (!anchor) anchor = comment.shape.anchor.parse({ kind: 'project', ...(input.view ? { stage: input.view } : {}) });
      // The same checks a comment always had: the place must exist, and a Final comment names the cut on show.
      let seen: Doc<'version'> | null = null;
      if (!current && !input.stepId) {
        const request = commentRequest(ctx, { projectId: project.id, anchor, about: input.about, text: words });
        anchor = request.anchor;
        seen = request.seen;
      }
      const message = { by: 'user' as const, at: now(), text: words };
      const view = input.view ?? current?.data.view ?? anchor.stage;
      return ctx.store.write(ctx.actor, current ? 'Changed a comment' : 'Saved a comment', (w) => {
        const saved = current
          ? w.update('comment', current.id, {
            // Words still waiting are replaced; a closed comment gets a new line and waits again.
            messages: current.data.state === 'pending' ? [...current.data.messages.slice(0, -1), message] : [...current.data.messages, message],
            state: 'pending', round: null, outcome: '', outcomeNote: '', resolved: false,
          })
          : w.create('comment', { projectId: project.id, anchor, about: input.about, versionLabel: seen?.data.label, messages: [message], sent: false, state: 'pending', ...(view ? { view } : {}), ...(input.stepId ? { stepId: input.stepId } : {}) }, { workspaceId: project.workspaceId });
        const waiting = commentsOf(ctx.store, project).filter((c) => c.data.state === 'pending' && c.id !== saved.id).length + 1;
        return { ...brief(saved), waiting, said: `Saved. I have ${counted(waiting, 'comment')} from you now. I will not start until you ask.` };
      });
    },
  }),
  defineOp({
    name: 'comment_remove', title: 'Delete a comment', personOnly: true,
    description: 'Deletes a comment that is still waiting. One being acted on, or closed, stays as the record of what was asked.',
    input: z.object({ commentId: id }),
    run: (ctx, input) => {
      const current = ctx.store.get('comment', input.commentId);
      if (current.data.state !== 'pending') throw new StoreError('conflict', current.data.state === 'acting' ? 'This comment is being acted on.' : 'A closed comment stays as the record of what was asked.');
      return ctx.store.write(ctx.actor, 'Deleted a comment', (w) => (w.remove(current.id), { removed: current.id }));
    },
  }),
  defineOp({
    name: 'feedback_act', title: 'Act on the comments', personOnly: true,
    description: 'Hands an agent every comment waiting on a piece, and the board changes not yet sent, in one go. The agent plans which steps to do again, each is done once, and every comment is closed with what happened.',
    input: z.object({ projectId: id, ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (openRound(project)) throw new StoreError('conflict', 'The comments are being acted on already. Stop that first, or wait for it to finish.');
      const pending = commentsOf(ctx.store, project).filter((c) => c.data.state === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const board = boardChanges(ctx.store, project);
      const changes = board.items.length + board.lines.length;
      if (!pending.length && !changes) throw new StoreError('invalid', 'There are no comments waiting.');
      const steps = stepsOf(ctx.store, project).filter((s) => s.step.kind === 'agent' || s.step.kind === 'check');
      const n = Math.max(0, ...project.data.rounds.map((r) => r.n)) + 1;
      const all = ctx.store.list('connector', project.workspaceId).filter((c) => c.data.projectId === project.id);
      const about = (itemId: string) => all.flatMap((c) => (c.data.from === itemId ? [c.data.to] : c.data.to === itemId ? [c.data.from] : []));
      const text = [
        `Act on my feedback on ${pieceName(project)}. I saved ${[pending.length ? counted(pending.length, 'comment') : '', changes ? `${counted(changes, 'change')} on the board` : ''].filter(Boolean).join(' and ')}, and nothing has been done about any of it yet. Read project_get first.`,
        pending.length ? `The comments:\n${pending.map((c, i) => told(ctx, project, c, i + 1)).join('\n')}` : '',
        changes ? `My changes on the board since I last handed it over:\n${[
          ...board.items.map((i) => `- ${i.data.edited ? 'I reworded your ' : ''}${i.data.kind} ${i.id}${i.data.space === 'board' ? '' : ` on draft ${i.data.space}`}: ${JSON.stringify([i.data.title, i.data.text, i.data.url].filter(Boolean).join(' · ') || (i.data.media ? '(a picture)' : '(from the Library)'))}${about(i.id).length ? `, about ${about(i.id).join(' and ')}` : ''}`),
          ...board.lines.filter((c) => !board.items.some((i) => i.id === c.data.from || i.id === c.data.to)).map((c) => `- connected ${c.data.from} to ${c.data.to}`),
        ].join('\n')}\nA sticky or note connected to something is about that thing.` : '',
        `This turn is for planning only. The steps of how this piece is made that can be done again:\n${steps.map((s) => `- ${s.step.id}: ${s.step.title} (${VIEW_NAME[s.view]})`).join('\n')}`,
        'Decide which of those steps each comment concerns, so that each step is done again once, with every comment that concerns it. Say it with feedback_plan: the steps in the order to do them, each with its commentIds and one line on what to change. Then each step is done again in a turn of its own, where the changes are made and those comments are closed.',
        `A comment that needs nothing done again (a question, or something that is already so) you close now with comment_outcome: "no-change" and your reason, or "done" with the answer.${changes ? ' The board changes go with the step that reads the board: name them in its line.' : ''} Change nothing else in this turn, and make no pictures or video.`,
      ].filter(Boolean).join('\n\n');
      const label = pending.length ? `Act on ${counted(pending.length, 'comment')}` : 'Act on the board changes';
      const sent = ctx.agents.send({ workspaceId: project.workspaceId, place: `project:${project.id}`, attachments: [], text, label, provider: input.provider, model: input.model, effort: input.effort });
      return ctx.store.write(ctx.actor, `Asked an agent to act on ${counted(pending.length, 'comment')}`, (w) => {
        for (const c of pending) w.update('comment', c.id, { state: 'acting', round: n, sent: true });
        for (const i of board.items) w.update('boardItem', i.id, { sent: true });
        for (const c of board.lines) w.update('connector', c.id, { sent: true });
        const round: Round = { n, commentIds: pending.map((c) => c.id), board: changes, status: 'acting', startedAt: now(), endedAt: '', messageId: sent.messageId, planned: false, steps: [], summary: '' };
        w.update('project', project.id, (data) => ({ ...data, rounds: [...data.rounds, round].slice(-200) }));
        return { round: n, comments: pending.length, boardChanges: changes, threadId: sent.threadId };
      });
    },
  }),
  defineOp({
    name: 'feedback_plan', title: 'Plan what to do again', agentOnly: true,
    description: 'Your plan for the comments you were handed: the steps to do again, in order, each once, with the ids of the comments it is for and one line on what to change. Each step then runs in a turn of its own. A comment that needs no step done again is closed with comment_outcome instead.',
    input: z.object({ projectId: id, steps: z.array(z.object({ stepId: z.string().min(1).max(60), commentIds: z.array(id).max(200).default([]), brief: z.string().max(600).default('') })).max(12) }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const round = openRound(project);
      if (!round) throw new StoreError('conflict', 'No comments are being acted on for this piece.');
      if (round.steps.some((s) => s.status !== 'todo')) throw new StoreError('conflict', 'The plan is already being carried out.');
      const known = stepsOf(ctx.store, project).filter((s) => s.step.kind === 'agent' || s.step.kind === 'check');
      const seen = new Set<string>();
      const steps = input.steps.map((s) => {
        const at = known.find((k) => k.step.id === s.stepId);
        if (!at) throw new StoreError('invalid', `There is no agent step called ${s.stepId}. The steps are: ${known.map((k) => k.step.id).join(', ')}.`);
        if (seen.has(s.stepId)) throw new StoreError('invalid', `Each step is done again once: ${s.stepId} is listed twice. Give it all its comments in one entry.`);
        seen.add(s.stepId);
        const stray = s.commentIds.find((c) => !round.commentIds.includes(c));
        if (stray) throw new StoreError('invalid', `${stray} is not one of the comments you were handed.`);
        if (!s.commentIds.length && !round.board) throw new StoreError('invalid', `Say which comments ${s.stepId} is for.`);
        return { stepId: s.stepId, title: at.step.title, commentIds: s.commentIds, brief: s.brief, status: 'todo' as const };
      });
      // In the order the piece is made, whatever order they were listed in.
      steps.sort((a, b) => known.findIndex((k) => k.step.id === a.stepId) - known.findIndex((k) => k.step.id === b.stepId));
      setRound(ctx.store, project.id, round.n, 'Planned which steps to do again', (r) => { r.steps = steps; r.planned = true; });
      return { planned: steps.map((s) => s.stepId), next: steps.length ? 'End this turn now. Each step is done again in its own turn, with its comments.' : 'Close each comment with comment_outcome, then end this turn.' };
    },
  }),
  defineOp({
    name: 'comment_outcome', title: 'Say what happened to a comment', agentOnly: true,
    description: 'Closes a comment you were handed: "done" with what changed and where to see it, or "no-change" with your reason. Every comment is closed with one or the other.',
    input: z.object({ commentId: id, outcome: z.enum(['done', 'no-change']), note: z.string().min(3).max(600) }),
    run: (ctx, input) => {
      const current = ctx.store.get('comment', input.commentId);
      if (current.data.state !== 'acting') throw new StoreError('conflict', current.data.state === 'pending' ? 'The person has not asked for this comment to be acted on yet.' : 'This comment is closed already.');
      humanized(ctx, current.workspaceId!, input.note);
      const saved = ctx.store.write(ctx.actor, input.outcome === 'done' ? 'Acted on a comment' : 'Left a comment as it is', (w) => brief(w.update('comment', current.id, {
        state: 'done', outcome: input.outcome, outcomeNote: input.note, resolved: true,
        messages: [...current.data.messages, { by: 'agent' as const, at: now(), text: input.note }],
      })));
      const project = ctx.store.find('project', current.data.projectId);
      const round = project ? openRound(project) : null;
      // The last comment closed ends a round whose steps are over.
      if (project && round && round.planned && round.steps.every((s) => s.status === 'done' || s.status === 'failed')) settleRound(ctx.store, project.id, round.n);
      return { id: saved.id, outcome: saved.outcome };
    },
  }),
  defineOp({
    name: 'feedback_stop', title: 'Stop acting on the comments', personOnly: true,
    description: 'Ends the round under way. Comments not yet closed are saved and wait again.',
    input: z.object({ projectId: id }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const round = openRound(project);
      if (!round) throw new StoreError('conflict', 'No comments are being acted on.');
      const turn = round.messageId ? ctx.store.find('message', round.messageId) : null;
      release(ctx.store, project, round.n, 'Stopped. Your comments are saved.');
      // Whatever is working for the round stops: the planning turn, or the step being done again.
      const run = project.data.runId ? ctx.store.find('workflowRun', project.data.runId) : null;
      const running = run && round.steps.some((s) => s.status === 'running') && (run.data.status === 'running');
      try {
        if (running) ctx.runner.stop(run!.id);
        else if (turn && ctx.agents.current(turn.data.threadId) === turn.id) void ctx.agents.stop(turn.data.threadId).catch(() => {});
      } catch (error) {
        console.error('[feedback]', error);
      }
      return { stopped: true, waiting: commentsOf(ctx.store, ctx.store.get('project', project.id)).filter((c) => c.data.state === 'pending').length };
    },
  }),
];
