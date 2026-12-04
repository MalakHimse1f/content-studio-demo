// Rules the studio enforces itself, whatever an agent or a form sends.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { bareName, toolCost, unclearAsk } from '../src/agents/paid.ts';
import { redactAsk } from '../src/util/redact.js';
import { roomForOneMore, worstCase } from '@studio/shared/spending';
import { createStudio, type Studio } from '../src/app.ts';

let studio: Studio;
let base: string;
let home: string;

const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('changing one field leaves every other as it was', async () => {
  const made = (await op('workspace_create', { name: 'Northwind', kind: 'client', website: 'northwind.example', timezone: 'Europe/London' })).result;
  await op('workspace_update', { id: made.id, patch: { budget: { monthlyLimit: 50, unit: 'credits' } } });
  const after = (await op('workspace_update', { id: made.id, patch: { about: 'Boats.' } })).result;
  assert.deepEqual([after.kind, after.website, after.timezone, after.budget.monthlyLimit, after.about], ['client', 'northwind.example', 'Europe/London', 50, 'Boats.']);
  assert.equal((await op('workspace_update', { id: made.id, patch: { budget: { unit: 'USD' } } })).ok, false);

  const account = (await op('account_save', { account: { type: 'brand', name: 'Northwind', platforms: [{ platform: 'tiktok', handle: '@north' }] } }, made.id)).result;
  const renamed = (await op('account_save', { id: account.id, account: { voice: 'Dry.' } }, made.id)).result;
  assert.equal(renamed.platforms.length, 1);
  assert.equal(renamed.type, 'brand');

  const note = (await op('note_save', { text: 'Sells canoes.', topic: 'facts' }, made.id)).result;
  const widened = (await op('note_save', { id: note.id, scope: 'everyone', workspaceId: made.id }, made.id)).result;
  assert.equal(widened.topic, 'facts');
  assert.equal((await op('note_save', { id: widened.id, text: 'Sells kayaks.' }, made.id)).result.topic, 'facts');
});

test('only reading is free; making media needs an estimate; the rest is put to the person', () => {
  for (const name of ['get_generation_cost', 'list_generations', 'creative_get_flow_run_status', 'search_music', 'estimate_video_cost', 'preview_sound_effect', 'jobs_wait']) assert.equal(toolCost(name), 'free', name);
  for (const name of ['generate_image', 'creative_generate_video', 'upscale_video', 'apps_invoke', 'canvas_run', 'gpu_job_start', 'remove_background', 'creative_edit_image', 'create_voice', 'creative_run_flow_nodes', 'generate_video_preview']) assert.equal(toolCost(name), 'paid', name);
  for (const name of ['send-email', 'create_folder', 'execute_sql', 'media_upload', 'upload_image', 'publish_project']) assert.equal(toolCost(name), 'unclear', name);
  assert.equal(toolCost('confirm_upload'), 'free');
  assert.equal(bareName('mcp__claude_ai_Artlist__generate_video'), 'generate_video');
  assert.equal(unclearAsk('claude_ai_Artlist', 'upload_image').title, 'Send a file to Artlist?');
});

test('the most an estimate can spend counts every call at the dearest price', () => {
  assert.deepEqual(worstCase([{ count: 4, unitCost: 2 }, { count: 1, unitCost: 30 }], 1), { total: 38, ceiling: 180 });
  const base = { items: [{ label: 'a', count: 2, unitCost: 10 }], retries: 0, ceiling: 20, spent: 0, calls: 0 } as never as Parameters<typeof roomForOneMore>[0];
  assert.ok(roomForOneMore(base));
  assert.ok(!roomForOneMore({ ...base, calls: 2 }));
  assert.ok(!roomForOneMore({ ...base, calls: 1, spent: 15 }));
  assert.ok(!roomForOneMore({ ...base, ceiling: null }));
});

test('a signed upload address shows where a file goes, without its signature', () => {
  const upload = 'curl -X PUT --data-binary @media/m_1.png "https://files.example.com/a.png';
  const shown = redactAsk([`${upload}?X-Amz-Signature=abc&token=xyz"`, 'export TOKEN=1 authorization: bearer abc'].join('\n'));
  assert.equal(shown, [`${upload}?[signature hidden]"`, '[redacted]'].join('\n'));
});
