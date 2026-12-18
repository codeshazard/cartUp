import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase } from '../server/storage/database.mjs';

test('discovery limits matching rooms and requests after filtering', async t => {
  const previous = process.env;
  process.env = { ...previous, COMMONCART_DB: ':memory:', MONGODB_URI: '', VERCEL: '' };
  t.after(() => { process.env = previous; });
  const db = await connectDatabase();
  t.after(() => db.local.close());

  for (let created = 0; created <= 501; created++) {
    const entry = { id: String(created), created, area: created <= 1 ? 'local' : 'distant' };
    await db.saveRoom({ ...entry, items: ['private'] });
    await db.addRequest(entry);
  }
  for (const table of ['rooms', 'requests']) {
    const nearby = await db.discover(table, 0, entry => entry.area === 'local');
    assert.deepEqual(nearby, [{ id: '1', created: 1, area: 'local' }]);
    const all = await db.discover(table, 0, () => true);
    assert.equal(all.length, 500);
    assert.equal(all[0].id, '501');
    assert.equal(all.at(-1).id, '2');
  }
});
