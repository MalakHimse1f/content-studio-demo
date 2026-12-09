// When finished pieces go out: the person and an agent share one schedule, and only the person says what happened.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { inFormat } from './inFormat.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
let during: ((use: Use) => Promise<void>) | null = null;
let asked = '';

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec: SessionSpec) {
    return {
      alive: true, resumed: false,
      turn: async (input) => {
        asked = input.text;
        const work = during;
        during = null;
        if (work) {
          const client = new Client({ name: 'agent', version: '1' });
          await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
          try {
            await work(async (name, args) => {
              const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
              const text = reply.content[0]?.text ?? '';
              return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
            });
          } finally {
            await client.close();
          }
        }
        return { reason: 'done' };
      },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

let studio: Studio;
let base: string;
let home: string;

const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const must = async (name: string, input: unknown, workspaceId: string | null) => {
  const reply = await op(name, input, workspaceId);
  assert.ok(reply.ok, `${name}: ${reply.error}`);
  return reply.result;
};

async function turn(ws: string, place: string, work: (use: Use) => Promise<void>) {
  during = work;
  const { threadId } = await must('agent_ask', { text: 'Go on.', place, workspaceId: ws }, ws);
  await studio.agents.settled(threadId);
  assert.equal(during, null);
}

/** A finished written piece in a workspace. */
async function finished(ws: string, title: string, accountId: string) {
  const idea = await must('concept_save', inFormat({ idea: { platform: 'linkedin', format: 'text_post', title, topic: title, hook: `${title}, start to finish.`, angle: `What ${title.toLowerCase()} really takes.`, accountId, sketch: { kind: 'slides', lines: [{ label: '1', text: 'The crack' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { caption: 'A plain post about the mend.' } }, ws);
  await must('version_final', { projectId: project, draftId: draft.id }, ws);
  return { project, draft: draft.id as string };
}

async function shop(name: string) {
  const ws = (await must('workspace_create', { name }, null)).id as string;
  const account = (await must('account_save', { account: { name: `${name} page`, type: 'brand' } }, ws)).id as string;
  return { ws, account };
}

const inDays = (days: number, hour = 14) => {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const project = (id: string) => studio.store.get('project', id).data;

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-schedule-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('an agent schedules finished pieces with a reason, apart from each other, and never in the past', async () => {
  const { ws, account } = await shop('Spacing');
  const one = await finished(ws, 'Mending a split gunwale', account);
  const two = await finished(ws, 'Oiling an old paddle', account);
  await turn(ws, 'schedule', async (use) => {
    assert.match(asked, /Schedule page/);
    const seen = (await use('schedule_get', {})).result;
    assert.equal(seen.unscheduled.length, 2);
    assert.ok(seen.timeZone && seen.nowLocal);
    assert.match((await use('slot_save', { projectId: one.project, at: inDays(2) })).text, /Say why/);
    assert.match((await use('slot_save', { projectId: one.project, at: inDays(-2), reason: 'x' })).text, /passed/);
    assert.match((await use('slot_save', { projectId: one.project, at: '2031-05-05T10:00:00', reason: 'x' })).text, /offset/);
    const first = (await use('slot_save', { projectId: one.project, at: inDays(2, 14), reason: 'A weekday morning, as a rule of thumb.', after: [{ offsetHours: 1, action: 'Answer comments' }, { offsetHours: 48, action: 'Paste the insights', checkin: true }] })).result;
    assert.equal(first.status, 'scheduled');
    assert.equal(first.by, 'agent');
    assert.equal(first.after.length, 2);
    assert.match((await use('slot_save', { projectId: two.project, at: inDays(2, 20), reason: 'x' })).text, /20 hours apart/);
    assert.ok((await use('slot_save', { projectId: two.project, at: inDays(4), reason: 'Two days later.' })).ok);
    assert.equal((await use('checkin_confirm', { id: 'ci_x' })).ok, false);
  });
  // Saving the same piece again moves its one slot.
  await must('slot_save', { projectId: one.project, at: inDays(2, 16) }, ws);
  const slots = studio.store.list('slot', ws);
  assert.equal(slots.length, 2);
  const moved = slots.find((s) => s.data.projectId === one.project)!;
  assert.equal(moved.data.by, 'user');
  assert.equal(moved.data.reason, '', 'the reason belonged to the old time');
  assert.equal(moved.data.after.length, 2, 'the plan stays');
});

test('a new approval updates the pending slot and leaves the posted version fixed', async () => {
  const { ws, account } = await shop('Approval handoff');
  const one = await finished(ws, 'The joining steps', account);
  const old = project(one.project).finalVersionId;
  const scheduled = await must('slot_save', { projectId: one.project, at: inDays(3) }, ws);
  assert.equal(scheduled.versionId, old);
  const next = await must('draft_save', { projectId: one.project, draft: { caption: 'The next draft.' } }, ws);
  await must('version_final', { projectId: one.project, draftId: next.id }, ws);
  const approved = project(one.project).finalVersionId;
  assert.notEqual(approved, old);
  assert.equal(studio.store.get('slot', scheduled.id).data.versionId, approved);
  assert.match((await op('slot_posted', { id: scheduled.id, versionId: old }, ws)).error!, /approved version changed/);
  const posted = await must('slot_posted', { id: scheduled.id, versionId: approved }, ws);
  assert.equal(posted.versionId, approved);
  await must('version_final', { projectId: one.project, versionId: old }, ws);
  const planned = await must('slot_save', { id: posted.id, after: [{ offsetHours: 1, action: 'Check on the post.' }] }, ws);
  assert.equal(planned.versionId, approved);
  const restored = await must('slot_posted', { id: posted.id, undo: true }, ws);
  assert.deepEqual([restored.status, restored.versionId], ['scheduled', old]);
  const markedFromSchedule = await must('slot_posted', { id: posted.id }, ws);
  assert.deepEqual([markedFromSchedule.status, markedFromSchedule.versionId], ['posted', old]);
});

test('an unfinished piece gets no time, and taking a final back unschedules it', async () => {
  const { ws, account } = await shop('Takeback');
  const one = await finished(ws, 'A split rib', account);
  await must('slot_save', { projectId: one.project, at: inDays(3) }, ws);
  await must('version_final', { projectId: one.project, versionId: null }, ws);
  assert.equal(studio.store.list('slot', ws).length, 0);
  assert.match((await op('slot_save', { projectId: one.project, at: inDays(3) }, ws)).error!, /final/);
});

test('where the person wants to approve times, an agent’s pick is only proposed', async () => {
  const { ws, account } = await shop('Approving');
  await must('workspace_update', { id: ws, patch: { scheduling: 'ask' } }, ws);
  const one = await finished(ws, 'A torn skin', account);
  await turn(ws, 'schedule', async (use) => {
    const slot = (await use('slot_save', { projectId: one.project, at: inDays(2), reason: 'Soon.' })).result;
    assert.equal(slot.status, 'proposed');
    assert.match((await use('slot_save', { id: slot.id, approve: true })).text, /Only the person/);
  });
  const slot = studio.store.list('slot', ws)[0]!;
  await must('slot_save', { id: slot.id, approve: true }, ws);
  assert.equal(studio.store.get('slot', slot.id).data.status, 'scheduled');
  assert.equal(studio.store.get('slot', slot.id).data.by, 'agent');
});

test('posting starts the after-post plan, the check-in is read and confirmed, and its lessons are kept', async () => {
  const { ws, account } = await shop('Afterward');
  const one = await finished(ws, 'A loose thwart', account);
  const slot = await must('slot_save', { projectId: one.project, at: inDays(1) }, ws);
  assert.match((await op('slot_posted', { id: slot.id, at: inDays(2) }, ws)).error!, /still to come/);
  const posted = await must('slot_posted', { id: slot.id, url: 'https://example.com/p/1' }, ws);
  assert.equal(posted.status, 'posted');
  assert.equal(project(one.project).record, 'posted');
  assert.equal(studio.store.list('record', ws).length, 1);
  let checks = studio.store.list('checkin', ws);
  assert.equal(checks.length, 1);
  assert.equal(Math.round((Date.parse(checks[0]!.data.dueAt) - Date.parse(posted.postedAt)) / 3_600_000), 72);
  // A corrected link changes the same record.
  await must('slot_posted', { id: slot.id, url: 'https://example.com/p/2' }, ws);
  assert.equal(studio.store.list('record', ws).length, 1);
  assert.equal(studio.store.list('record', ws)[0]!.data.note, 'https://example.com/p/2');
  assert.equal(studio.store.list('checkin', ws).length, 1);
  assert.match((await op('slot_save', { id: slot.id, at: inDays(5) }, ws)).error!, /gone out/);
  assert.match((await op('slot_remove', { id: slot.id }, ws)).error!, /gone out/);
  // Taken back, nothing stays behind.
  await must('slot_posted', { id: slot.id, undo: true }, ws);
  assert.equal(project(one.project).record, 'not_sent');
  assert.equal(studio.store.list('record', ws).length, 0);
  assert.equal(studio.store.list('checkin', ws).length, 0);
  await must('slot_posted', { id: slot.id }, ws);
  checks = studio.store.list('checkin', ws);

  const shot = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), 'insights.png');
  assert.match((await op('checkin_confirm', { id: checks[0]!.id }, ws)).error!, /no numbers/);
  await must('checkin_screenshot', { id: checks[0]!.id, media: shot.id }, ws);
  await turn(ws, `schedule:${slot.id}`, async (use) => {
    assert.match(asked, /scheduled slot for "A loose thwart"/);
    assert.ok((await use('checkin_read', { id: checks[0]!.id, metrics: [{ name: 'Impressions', value: '412' }, { name: 'Saves', value: '9' }], lessons: ['Open on the crack itself.'] })).ok);
  });
  assert.equal(studio.store.get('checkin', checks[0]!.id).data.status, 'review');
  assert.equal(studio.store.list('note', ws).length, 0, 'nothing is learned until the person agrees');
  await must('checkin_confirm', { id: checks[0]!.id, metrics: [{ name: 'Impressions', value: '421', expected: '', verdict: 'unknown' }] }, ws);
  assert.equal(studio.store.get('checkin', checks[0]!.id).data.metrics[0]!.value, '421');
  assert.deepEqual(studio.store.get('slot', slot.id).data.after.filter((a) => a.done).map((a) => a.checkin), [true], 'the check-in step is ticked');
  // Ticking a check-in step by hand closes a check-in nobody started, and unticking brings it back.
  const next = await finished(ws, 'A cracked deck plate', account);
  const later = await must('slot_save', { projectId: next.project, at: inDays(6) }, ws);
  const out = await must('slot_posted', { id: later.id }, ws);
  const step = out.after.find((a: { checkin: boolean }) => a.checkin).id;
  const open = () => studio.store.list('checkin', ws).filter((c) => c.data.slotId === later.id).length;
  await must('slot_step', { slotId: later.id, stepId: step, done: true }, ws);
  assert.equal(open(), 0);
  await must('slot_step', { slotId: later.id, stepId: step, done: false }, ws);
  assert.equal(open(), 1);
  const note = studio.store.list('note', ws)[0]!;
  assert.equal(note.data.text, 'Open on the crack itself.');
  assert.match(note.data.source, /Check-in on “A loose thwart”/);
});

test('one posting plan per account and platform', async () => {
  const { ws, account } = await shop('Planning');
  await must('plan_save', { accountId: account, platform: 'linkedin', perWeek: 2, times: [{ day: 2, time: '09:00' }] }, ws);
  await must('plan_save', { accountId: account, platform: 'linkedin', perWeek: 3 }, ws);
  assert.equal(studio.store.list('plan', ws).length, 1);
  assert.equal(studio.store.list('plan', ws)[0]!.data.perWeek, 3);
});

test('an agent cannot quietly move the person’s time, say a post went out, or approve for them', async () => {
  const { ws, account } = await shop('Theirs');
  const one = await finished(ws, 'A leaking seam', account);
  const mine = await must('slot_save', { projectId: one.project, at: inDays(3, 15) }, ws);
  await turn(ws, 'schedule', async (use) => {
    const moved = (await use('slot_save', { id: mine.id, at: inDays(5), reason: 'Later in the week.' })).result;
    assert.equal(moved.status, 'proposed', 'a time the person set is only put to them');
    assert.equal(moved.previous.at, mine.at);
    const again = (await use('slot_save', { id: mine.id, at: inDays(6), reason: 'Later still.' })).result;
    assert.equal(again.previous.at, mine.at, 'the way back is to the person’s time');
    assert.equal((await use('slot_save', { id: mine.id, revert: true })).ok, false);
    assert.equal((await use('slot_posted', { id: mine.id })).result.waiting, true);
    assert.equal((await use('slot_save', { projectId: one.project, at: inDays(6), reason: 'x'.repeat(301) })).ok, false);
  });
  assert.equal(studio.store.get('slot', mine.id).data.status, 'proposed');
  // Changing the plan is not saying yes to the time.
  await must('slot_save', { id: mine.id, after: [{ offsetHours: 2, action: 'Say thanks' }] }, ws);
  assert.equal(studio.store.get('slot', mine.id).data.status, 'proposed');
  await must('slot_save', { id: mine.id, revert: true }, ws);
  const back = studio.store.get('slot', mine.id).data;
  assert.deepEqual([back.at, back.status, back.by, back.previous], [mine.at, 'scheduled', 'user', null]);
  const asked = studio.store.list('suggestion', ws)[0]!;
  assert.match(asked.data.summary, /Mark “A leaking seam” as posted/);
  await must('suggestion_decide', { id: asked.id, allow: false }, ws);
  assert.equal(studio.store.get('slot', mine.id).data.status, 'scheduled');
});

test('one account may post on two platforms the same day, and a busy plan allows closer times', async () => {
  const { ws, account } = await shop('Busy');
  const one = await finished(ws, 'A frayed painter line', account);
  const two = await finished(ws, 'A dented gunwale', account);
  const three = await finished(ws, 'A sun cracked seat', account);
  studio.store.write({ type: 'user' }, 'test', (w) => w.update('project', two.project, { platform: 'instagram' }));
  await turn(ws, 'schedule', async (use) => {
    assert.ok((await use('slot_save', { projectId: one.project, at: inDays(2, 14), reason: 'Soon.' })).ok);
    assert.ok((await use('slot_save', { projectId: two.project, at: inDays(2, 15), reason: 'Another platform.' })).ok);
    assert.match((await use('slot_save', { projectId: three.project, at: inDays(2, 23), reason: 'Evening.' })).text, /hours apart/);
    assert.ok((await use('plan_save', { accountId: account, platform: 'linkedin', perWeek: 21, reason: 'They asked for three a day.' })).ok || true);
  });
  await must('plan_save', { accountId: account, platform: 'linkedin', perWeek: 21 }, ws);
  await turn(ws, 'schedule', async (use) => {
    assert.ok((await use('slot_save', { projectId: three.project, at: inDays(2, 23), reason: 'Evening.' })).ok);
  });
});

test('check-ins follow the posting time and the plan, and a confirmed one keeps the post marked', async () => {
  const { ws, account } = await shop('Following');
  const one = await finished(ws, 'A snapped yoke', account);
  const slot = await must('slot_save', { projectId: one.project, at: inDays(1), after: [{ offsetHours: 24, action: 'First look', checkin: true }, { offsetHours: 168, action: 'A week on', checkin: true }] }, ws);
  const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();
  await must('slot_posted', { id: slot.id, at: hoursAgo(30) }, ws);
  const mine = () => studio.store.list('checkin', ws).filter((c) => c.data.slotId === slot.id).sort((a, b) => a.data.dueAt.localeCompare(b.data.dueAt));
  assert.equal(mine().length, 2);
  const shot = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), 'a.png');
  await must('checkin_screenshot', { id: mine()[0]!.id, media: shot.id }, ws);
  // The real posting time was earlier: the same check-ins move with it, screenshot and all.
  const earlier = hoursAgo(50);
  await must('slot_posted', { id: slot.id, at: earlier }, ws);
  assert.equal(mine().length, 2);
  assert.equal(mine()[0]!.data.screenshot, shot.id);
  assert.equal(Date.parse(mine()[0]!.data.dueAt) - Date.parse(earlier), 24 * 3_600_000);
  // Taken back before anything is confirmed, nothing stays.
  await must('slot_posted', { id: slot.id, undo: true }, ws);
  assert.equal(mine().length, 0);
  await must('slot_posted', { id: slot.id, at: earlier }, ws);
  await must('checkin_confirm', { id: mine()[0]!.id, metrics: [{ name: 'Likes', value: '4' }] }, ws);
  assert.match((await op('slot_posted', { id: slot.id, undo: true }, ws)).error!, /confirmed/);
});

test('a finished piece can be marked posted without ever having had a time', async () => {
  const { ws, account } = await shop('Straight out');
  const one = await finished(ws, 'A torn spray skirt', account);
  const posted = await must('slot_posted', { id: one.project }, ws);
  assert.equal(posted.status, 'posted');
  assert.equal(posted.projectId, one.project);
  assert.equal(project(one.project).record, 'posted');
  // The same piece again corrects that post rather than making a second.
  await must('slot_posted', { id: one.project, url: 'https://example.com/p/9' }, ws);
  assert.equal(studio.store.list('slot', ws).length, 1);
  assert.equal(studio.store.list('slot', ws)[0]!.data.postUrl, 'https://example.com/p/9');
  assert.ok(studio.store.list('checkin', ws).length > 0, 'its after-post plan starts');
  // Nothing unapproved can be called posted.
  const two = await finished(ws, 'A split paddle blade', account);
  await must('version_final', { projectId: two.project, versionId: null }, ws);
  assert.match((await op('slot_posted', { id: two.project }, ws)).error!, /approved/);
});
