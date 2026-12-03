import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toolName } from '../src/agents/acp.ts';

test('Antigravity tool names are read from the name, or from the title when there is none', () => {
  assert.equal(toolName({ name: 'mcp_studio_note_save' }), 'mcp__studio__note_save');
  assert.equal(toolName({ title: 'Run mcp_studio_note_save' }), 'mcp__studio__note_save');
  assert.equal(toolName({ name: 'run_command' }), 'Bash');
  assert.equal(toolName({ kind: 'fetch' }), 'WebFetch');
});
