const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const originalCwd = process.cwd();
let tmpDir;
let app;
let server;
let baseUrl;

function buildApp() {
  const routerPath = path.join(originalCwd, 'api.controller.js');
  delete require.cache[require.resolve(routerPath)];
  const router = require(routerPath);
  const expressApp = express();
  expressApp.use('/api', router);
  return expressApp;
}

test.before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codless-test-'));
  process.chdir(tmpDir);
  app = buildApp();
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  process.chdir(originalCwd);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /api lists files and starts empty', async () => {
  const res = await fetch(`${baseUrl}/api`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
});

test('POST /api upload and delete lifecycle works', async () => {
  const form = new FormData();
  form.append('files', new Blob(['hello world'], { type: 'text/plain' }), 'greeting.txt');

  const uploadRes = await fetch(`${baseUrl}/api`, { method: 'POST', body: form });
  assert.equal(uploadRes.status, 200);
  const upload = await uploadRes.json();

  assert.equal(upload.ok, true);
  assert.equal(upload.uploaded.length, 1);
  const uploadedName = upload.uploaded[0].name;

  const fileRes = await fetch(`${baseUrl}/api?file=${encodeURIComponent(uploadedName)}`);
  assert.equal(fileRes.status, 200);
  assert.equal(await fileRes.text(), 'hello world');

  const delRes = await fetch(`${baseUrl}/api?file=${encodeURIComponent(uploadedName)}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);

  const missingRes = await fetch(`${baseUrl}/api?file=${encodeURIComponent(uploadedName)}`);
  assert.equal(missingRes.status, 404);
});
