import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

test('startup reserves one admin, activates it once and preserves its password', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cartup-admin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const password = randomUUID();
  function boot(initial) {
    const script = `
      const {handleWeb} = await import('./server/server.mjs');
      const {DatabaseSync} = await import('node:sqlite');
      const db = new DatabaseSync(process.env.COMMONCART_DB);
      const count = db.prepare('SELECT count(*) n FROM support_admin JOIN users ON users.id=support_admin.user_id').get().n;
      db.close();
      const login = await handleWeb(new Request('http://localhost/api/login', {
        method:'POST', body:JSON.stringify({email:'admin',password:process.env.TEST_PASSWORD})
      }));
      const { token } = await login.json();
      const support = await handleWeb(new Request('http://localhost/api/support', {
        headers:{'X-CommonCart-Session':token || ''}
      }));
      console.log(JSON.stringify([count,login.status,support.status]));
    `;
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module','-e',script], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, COMMONCART_DB: join(dir,'test.sqlite'), VERCEL:'', MONGODB_URI:'',
        RAZORPAY_KEY_ID:'', RAZORPAY_KEY_SECRET:'', COMMONCART_ADMIN_PASSWORD:initial, TEST_PASSWORD:password }
    }));
  }
  assert.deepEqual(boot(''), [1,401,401]);
  assert.deepEqual(boot(password), [1,200,200]);
  assert.deepEqual(boot(randomUUID()), [1,200,200]);
});
