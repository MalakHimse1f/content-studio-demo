import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS, type Data, type Doc, type Kind } from '@studio/shared/domain';
import { feedbackRows } from '../../web/src/agent/feedback.ts';
import { words } from '../../web/src/agent/requests.ts';

const at = (second: number) => `2026-12-04T00:00:${String(second).padStart(2, '0')}.000Z`;
const doc = <K extends Kind>(kind: K, id: string, second: number, input: unknown, workspaceId = 'ws'): Doc<K> => ({
  kind, id, workspaceId, rev: 1, createdAt: at(second), updatedAt: at(second), createdBy: 'You', updatedBy: 'You',
  data: KINDS[kind].parse(input) as Data<K>,
});
const project = doc('project', 'piece', 0, { title: 'A piece', format: 'carousel', platform: 'instagram' });
const thread = doc('thread', 'main', 0, { title: 'Project feedback', place: 'project:piece', provider: 'codex' });
const note = (id: string, text: string, second: number, fields: Partial<Data<'message'>> = {}) =>
  doc('message', id, second, { threadId: thread.id, role: 'user', parts: [{ type: 'text', text }], ...fields });
const pinned = (id: string, second: number, requestId?: string, text = 'Cut this.') =>
  doc('comment', id, second, { projectId: project.id, anchor: { kind: 'item', targetId: 'card' }, messages: [{ by: 'user', at: at(second), text, requestId }] });

test('identical anchored and general feedback are associated only through their own requests', () => {
  const first = pinned('first', 2, 'first-ask');
  first.data.messages.push({ by: 'agent', at: at(3), text: 'Trimmed.', requestId: 'first-ask' });
  const second = pinned('second', 6, 'second-ask');
  const rows = feedbackRows(project, [thread], [
    note('first-ask', 'Cut this.', 2),
    note('first-reply', 'Trimmed.', 3, { role: 'agent', parts: [{ type: 'text', text: 'Trimmed.' }, { type: 'estimate', estimateId: 'approval' }] }),
    note('general', 'Cut this.', 4),
    note('general-reply', 'Trimmed.', 5, { role: 'agent' }),
    note('second-ask', 'Cut this.', 6),
  ], [], [first, second], []);
  assert.deepEqual(rows.map((r) => r.id), ['first:0', 'first-reply', 'first:1', 'general', 'general-reply', 'second:0']);
  const result = rows.find((r) => r.id === 'first-reply');
  assert.equal(result?.kind, 'result');
  assert.deepEqual((result.request.results[0] as Doc<'message'>).data.parts, [{ type: 'estimate', estimateId: 'approval' }]);
  assert.equal(rows.filter((r) => r.kind === 'request' && words(r.asked) === 'Cut this.').length, 1);
});

test('saved legacy links require the server comment and project markers, and keep the original label', () => {
  const old = pinned('old-comment', 5);
  old.data.resolved = true;
  old.data.anchor.kind = 'frame';
  const prompt = (id: string, piece: string) => `A comment (${id}) on item gone in “Previously named” (project ${piece}, carousel for Instagram): "Cut this."\nRead project_get. Make the change it asks for.`;
  const label = 'On the old card: Opening idea: Cut this.';
  const foreign = doc('thread', 'foreign', 0, { ...thread.data, place: 'project:someone-else' });
  const rows = feedbackRows(project, [thread, foreign], [
    note('not-a-link', label, 1),
    note('wrong-project', label, 2, { prompt: prompt(old.id, 'someone-else') }),
    note('foreign-link', label, 3, { threadId: foreign.id, prompt: prompt(old.id, project.id) }),
    note('wrong-comment', label, 4, { prompt: prompt('another-comment', project.id) }),
    note('proper-link', label, 5, { prompt: prompt(old.id, project.id)
      + ' They said it looking at version A2 (old-version). If only words the studio set over a picture need changing, draft_save does it.' }),
  ], [], [old], []);
  assert.deepEqual(rows.map((r) => r.id), ['not-a-link', 'wrong-project', 'wrong-comment', 'old-comment:0']);
  const saved = rows.at(-1);
  assert.equal(saved?.kind, 'comment');
  assert.equal(saved?.kind === 'comment' && saved.about, 'the old card: Opening idea');
  assert.equal(saved?.kind === 'comment' && saved.request?.id, 'proper-link');
  assert.equal(saved?.kind === 'comment' && saved.comment.data.anchor.versionId, 'old-version');
  assert.equal(saved?.kind === 'comment' && saved.comment.data.versionLabel, 'A2');
});

test('Board, queued requests, comments and fresh-eyes reviews sort together and stay on their project', () => {
  const otherThread = doc('thread', 'elsewhere', 0, { ...thread.data, place: 'project:other' });
  const anotherWorkspace = doc('thread', 'other-ws', 0, thread.data, 'other-workspace');
  const aside = doc('thread', 'look', 0, { ...thread.data, aside: true });
  const review = doc('review', 'a-look', 7, { projectId: project.id, draftId: 'draft', status: 'done', mark: 'mark', threadId: aside.id, messageId: 'look-request' });
  const savedReview = doc('review', 'saved-look', 8, { projectId: project.id, draftId: 'draft', status: 'done', mark: 'older' });
  const sent = note('board', 'Sent 1 change on the board', 1, { boardSend: { cards: ['card'], count: 1 } });
  const queued = note('queued', 'One more thing', 2, { queued: true });
  const fresh = note('look-request', 'Look at draft A with fresh eyes', 3, { threadId: aside.id });
  const otherComment = pinned('different-piece', 6);
  otherComment.data.projectId = 'other';
  const comment = pinned('pin', 4);
  comment.data.messages.push({ by: 'user', at: at(9), text: 'And shorten the end.' });
  const all = (message: Doc<'message'>) => feedbackRows(project, [otherThread, thread, aside, anotherWorkspace], [
    fresh, note('other-message', 'Never here', 1, { threadId: otherThread.id }), sent, message,
    note('foreign-workspace', 'Never here either', 4, { threadId: anotherWorkspace.id }),
    note('late-reply', 'General reply', 10, { role: 'agent' }),
  ], [], [otherComment, comment], [review, savedReview]);
  const expected = ['board', 'queued', 'look-request', 'pin:0', 'a-look', 'saved-look', 'pin:1', 'late-reply'];
  assert.deepEqual(all(queued).map((r) => r.id), expected);
  assert.deepEqual(all({ ...queued, data: { ...queued.data, queued: false, readAt: at(8) } }).map((r) => r.id), expected);
  const board = all(queued)[0];
  assert.deepEqual(board?.kind === 'request' && board.board?.cards, ['card']);
});
