const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { createDocumentStorage } = require('../src/services/document-storage');

test('uses private S3 objects and reads legacy disk files during a storage migration', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'firstgear-documents-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const key = randomUUID() + '.pdf';
  const body = Buffer.from('%PDF-Test');
  const calls = [];
  const client = {
    async send(command) {
      const name = command.constructor.name;
      calls.push({ name, input: command.input });
      if (name === 'GetObjectCommand') {
        if (calls.filter(call => call.name === name).length > 1) throw Object.assign(new Error(), { name: 'NoSuchKey' });
        return { Body: Readable.from(body), ContentLength: body.length };
      }
    },
  };
  const storage = createDocumentStorage({ client, bucket: 'private-documents', directory });
  await storage.put(key, body);
  assert.deepEqual(calls[0], { name: 'PutObjectCommand', input: {
    Bucket: 'private-documents', Key: key, Body: body, ContentType: 'application/pdf',
    IfNoneMatch: '*', CacheControl: 'private, no-store',
  } });
  const remote = await storage.open(key);
  assert.equal(remote.size, body.length);
  const collect = async stream => {
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  assert.deepEqual(await collect(remote.stream), body);
  await writeFile(join(directory, key), body);
  assert.deepEqual(await collect((await storage.open(key)).stream), body);
  await storage.remove(key);
  assert.equal(calls.at(-1).name, 'DeleteObjectCommand');
  await assert.rejects(storage.open('../outside.pdf'), /Invalid document storage key/);
});
