// What each button asks an agent, kept word for word, so moving the prompts into workflows changes nothing. Each also
// names the workflow it starts and what it starts it with.
// Run with CAPTURE=1 to write the record again (only when a change to a prompt is meant).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import type { Doc, Kind } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import * as tasks from '../src/lib/tasks.ts';

const RECORD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'tasks.json');

const doc = <K extends Kind>(kind: K, id: string, data: Record<string, unknown>) =>
  ({ id, kind, workspaceId: 'ws_1', rev: 1, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '', data }) as unknown as Doc<K>;

test('every research and making button asks what it always has', () => {
  const site = doc('workspace', 'ws_1', { name: 'Kiln', website: 'https://www.kiln.example/about' });
  const bare = doc('workspace', 'ws_2', { name: 'Bare', website: '  ' });
  const person = doc('account', 'acc_1', { type: 'person', name: 'Mara Kiln' });
  const brand = doc('account', 'acc_2', { type: 'brand', name: 'Kiln Studio' });
  const peer = doc('peer', 'peer_1', { name: 'Pale Roast' });
  const source = doc('capture', 'cap_1', {});
  const book = playbooksFor([], null).find((b) => b.key === 'video')!;
  const asked = {
    readSite: [tasks.readSite(site), tasks.readSite(bare)],
    draftPlan: tasks.draftPlan(site),
    changePlan: tasks.changePlan(site, 'More carousels'),
    recheckIdeas: [tasks.recheckIdeas(3, 1), tasks.recheckIdeas(4, 5)],
    findAccounts: [tasks.findAccounts(site), tasks.findAccounts(bare)],
    findCompetitors: tasks.findCompetitors(site),
    findCreators: tasks.findCreators(site),
    readPeer: tasks.readPeer(peer),
    learnVoice: [tasks.learnVoice(person), tasks.learnVoice(brand)],
    checkNumbers: tasks.checkNumbers(person),
    learnFormat: tasks.learnFormat(site),
    findSources: tasks.findSources(site),
    breakDown: tasks.breakDown(source),
    tryPlaybook: tasks.tryPlaybook(site, book),
    styleFromExample: [
      tasks.styleFromExample(site, { links: ['https://a.example/1'], files: 0, type: '', typeName: '', note: '', brandOnly: false }),
      tasks.styleFromExample(site, { links: ['https://a.example/1', 'https://a.example/2'], files: 2, type: 'camera-demo', typeName: 'Demo to camera', note: 'calmer', brandOnly: true }),
      tasks.styleFromExample(site, { links: [], files: 1, type: 'ugc', typeName: 'UGC', note: '', brandOnly: false }),
    ],
  };
  const now = JSON.parse(JSON.stringify(asked));
  if (process.env.CAPTURE) {
    fs.mkdirSync(path.dirname(RECORD), { recursive: true });
    fs.writeFileSync(RECORD, `${JSON.stringify(now, null, 2)}\n`);
  }
  const kept = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
  for (const name of Object.keys(kept)) assert.deepEqual(now[name], kept[name], name);
});
