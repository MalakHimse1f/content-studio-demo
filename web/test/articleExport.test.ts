import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { articleArchive } from '../src/studio/articleExport.ts';

test('article export works with a stream reader and no async iterator', async () => {
  const first = Uint8Array.of(8, 5, 12);
  const second = Uint8Array.of(20, 41);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(first);
      controller.enqueue(second);
      controller.close();
    },
  });
  Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
  const markdown = '# Illustrated article\n\n![Rain gauge](images/gauge.jpg)\n';
  const archive = await articleArchive({
    markdown,
    paths: new Map([['gauge', 'images/gauge.jpg']]),
  }, async (input) => {
    assert.equal(input, '/media/gauge');
    return { ok: true, body: stream } as Response;
  });
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  assert.equal(strFromU8(files['article.md']!), markdown);
  assert.deepEqual(files['images/gauge.jpg'], Uint8Array.of(...first, ...second));
  assert.equal(stream.locked, false);
});
