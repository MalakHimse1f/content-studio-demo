import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Doc } from '../src/domain.ts';
import { typesFor, unplanned } from '../src/posts.ts';

const strategy = (version: number, locked: boolean, formats: string[]) => ({
  id: `st${version}`, kind: 'strategy', workspaceId: 'ws1',
  data: { version, locked, cadence: [{ accountId: 'a1', platform: 'instagram', perWeek: 3, formats, reason: '' }] },
}) as unknown as Doc<'strategy'>;

test('types the locked strategy plans no posts of are named, so the person is told before research skips them', () => {
  const plan = [strategy(1, true, ['text_post']), strategy(2, true, ['carousel', 'ugc_video']), strategy(3, false, ['image_post'])];
  assert.deepEqual(unplanned(['text_post', 'carousel', 'short_video'], plan, 'ws1'), ['text_post'], 'the newest locked version counts, and UGC is a short video');
  assert.deepEqual(unplanned(['text_post'], [strategy(1, false, ['carousel'])], 'ws1'), [], 'no locked strategy, nothing to warn of');
  assert.deepEqual(unplanned(['text_post'], [strategy(1, true, [])], 'ws1'), [], 'a strategy with no formats plans everything');
  assert.deepEqual(unplanned(['text_post'], plan, 'ws2'), [], 'another brand');
  const workspace = { id: 'ws1', data: { postTypes: [] } } as unknown as Doc<'workspace'>;
  assert.deepEqual(typesFor(workspace, [], plan).types, ['carousel', 'short_video'], 'the default is still what the plan posts');
});
