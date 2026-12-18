import test from 'node:test';
import assert from 'node:assert/strict';
import { orderProgress, readiness, shoppingGroups } from '../frontend/src/features/progress.js';

test('shopping list combines matching variants but preserves screenshots and different sizes', () => {
  const tea = { id: 'a', name: 'Tea 100g', quantity: 1, status: 'Agreed', link: 'https://example.test/tea' };
  const items = [tea, { ...tea, id: 'b', name: 'TEA 100g', quantity: 2 }, { ...tea, id: 'c', name: 'Tea 500g' },
    { ...tea, id: 'd', hasImage: true }, { ...tea, id: 'e', status: 'Quoted' }];
  assert.deepEqual([...shoppingGroups({ me: { host: true }, items }).values()].map(group => group.quantity), [3, 1, 1]);
  assert.equal(shoppingGroups({ me: { host: false }, items }).size, 0);
});

test('an unresolved report remains visible after pickup', () => {
  const room = { stage: 'placed', closed: true, me: { host: false },
    payments: [{ status: 'Paid to host', report: { status: 'escalated' } }] };
  assert.match(orderProgress(room), /report in progress/);
  room.payments[0].report.status = 'resolved';
  assert.match(orderProgress(room), /settled/);
});

// Node runs this test file in its own process. Never use the development database.
Object.assign(process.env, { COMMONCART_DB: ':memory:', MONGODB_URI: '', VERCEL: '',
  RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', COMMONCART_ADMIN_PASSWORD: '' });
const { handleWeb } = await import('../server/server.mjs');

async function request(path, session, data, expected = 200) {
  const response = await handleWeb(new Request('http://localhost/api/' + path, {
    headers: { 'X-CommonCart-Session': session || '', 'Content-Type': 'application/json' },
    method: data ? 'POST' : 'GET', body: JSON.stringify(data)
  }));
  const result = await response.json();
  assert.equal(response.status, expected, path + ' ' + (data?.action || '') + ' ' + (result.error || ''));
  return result;
}
async function register(name) {
  return (await request('register', null, { name, email: name + '@example.test', password: 'test-only' })).token;
}
const listing = () => ({ area: 'Central', pickup: 'Gate', store: 'Blinkit', listed: true,
  pickupStarts: Date.now() + 3600000, pickupEnds: Date.now() + 5400000 });

test('manual area search excludes orders near the previous device location', async () => {
  const host = await register('Local');
  const { room } = await request('rooms', host, { ...listing(), area: 'North', point: { lat: 20, lon: 75 } });
  const visitor = await register('NearbyVisitor');
  const gps = await request('nearby?area=Current%20area&lat=20&lon=75', visitor);
  assert.ok(gps.rooms.some(entry => entry.id === room.id));
  const typed = await request('nearby?area=South', visitor);
  assert.ok(!typed.rooms.some(entry => entry.id === room.id));
});

test('pickup window validation and discovery use the same listing', async () => {
  const host = await register('Organizer');
  const data = listing();
  await request('rooms', host, { ...data, pickupStarts: data.pickupEnds }, 400);
  await request('rooms', host, { ...data, pickupEnds: Date.now() + 90000000 }, 400);
  const { room } = await request('rooms', host, data);
  const buyer = await register('WindowBuyer');
  const { rooms } = await request('nearby?area=Central', buyer);
  assert.ok(!(await request('nearby?area=Central', host)).rooms.some(entry => entry.id === room.id));
  assert.ok((await request('my-orders', host)).orders.some(entry => entry.id === room.id && entry.hosting));
  assert.equal(rooms.find(entry => entry.id === room.id).time, room.time);
  assert.match(room.time, /IST$/);
});

test('unpaid changes invalidate quotes and host readiness follows distinct buyers', async () => {
  const host = await register('Host');
  const buyer = await register('Buyer');
  const other = await register('Other');
  const { room } = await request('rooms', host, listing());
  const act = async (who, data, status) => (await request('rooms/' + room.id, who, data, status)).room;
  assert.equal(readiness(room).ready, false);
  for (const who of [buyer, other]) await act(who, { action: 'join' });
  const add = { action: 'item', name: 'Tea', quantity: 1, link: 'https://example.test/tea' };
  const item = (await act(buyer, add)).items[0].id;
  await act(other, { action: 'remove-item', item }, 403);
  await act(buyer, { action: 'edit-item', item, quantity: 21 }, 400);
  await act(host, { action: 'quote', item, amount: '0' }, 400);
  const quote = (await act(host, { action: 'quote', item, amount: '25' })).items[0].quote;
  const declined = await act(buyer, { action: 'decline', item, quote });
  assert.equal(declined.items[0].paise, undefined);
  await act(buyer, { action: 'accept', item, quote }, 409);
  const revised = (await act(host, { action: 'quote', item, amount: '22' })).items[0].quote;
  await act(buyer, { action: 'accept', item, quote: revised });
  const edited = (await act(buyer, { action: 'edit-item', item, quantity: 2 })).items[0];
  assert.equal(edited.status, 'Requested');
  assert.equal(edited.quantity, 2);
  assert.equal(edited.quote, undefined);
  await act(buyer, { action: 'accept', item, quote: revised }, 404);
  const latest = (await act(host, { action: 'quote', item: edited.id, amount: '44' })).items[0];
  const agreed = await act(buyer, { action: 'accept', item: edited.id, quote: latest.quote });
  assert.match(orderProgress(agreed), /ready for checkout/);
  const otherView = await act(other, add);
  assert.deepEqual(otherView.groupCart, { pending: 1, lines: [{ item: { name: 'Tea' }, quantity: 2, paise: 4400 }] });
  assert.equal(otherView.items.length, 1);
  const second = otherView.items[0];
  const paid = await act(buyer, { action: 'pay', amount: 4400 });
  assert.match(orderProgress(paid), /Payment held/);
  await act(buyer, { action: 'remove-item', item: edited.id }, 409);
  await act(host, { action: 'lock' }, 409);
  assert.deepEqual(readiness(await act(host)), { paid: 1, total: 2, ready: false });
  await act(other, { action: 'remove-item', item: second.id });
  assert.equal(readiness(await act(host)).ready, true);
  assert.match(orderProgress(await act(host, { action: 'lock' })), /post order proof/);
});

test('combined cart sums whole agreed line prices once across buyers', () => {
  const base = { name: 'Milk', link: 'https://example.test/milk', status: 'Agreed' };
  const items = [{ ...base, buyer: 'a', quantity: 2, paise: 5500 },
    { ...base, buyer: 'b', quantity: 1, paise: 2900 },
    { ...base, buyer: 'c', quantity: 3, paise: 8000, status: 'Quoted' }];
  const [line] = shoppingGroups({ me: { host: true }, items }).values();
  assert.equal(line.quantity, 3);
  assert.equal(line.paise, 8400);
});

test('counteroffers require host approval and support custom totals', async () => {
  const host = await register('Seller');
  const buyer = await register('Shopper');
  const { room } = await request('rooms', host, listing());
  const act = async (who, data, status) => (await request('rooms/' + room.id, who, data, status)).room;
  await act(buyer, { action: 'join' });
  const item = (await act(buyer, { action: 'item', name: 'Milk', quantity: 8, link: 'https://example.test/milk' })).items[0].id;
  const quote = (await act(host, { action: 'quote', item, amount: '800' })).items[0].quote;
  const offer = { action: 'offer', item, quote, amount: '790' };
  await act(buyer, { ...offer, amount: '789.99' }, 400);
  await act(buyer, { ...offer, amount: '0', custom: true }, 400);
  const pending = await act(buyer, offer);
  assert.equal(pending.groupCart.lines.length, 0);
  await act(buyer, { action: 'pay', amount: 79000 }, 409);
  const decision = { action: 'accept-offer', item, quote: pending.items[0].quote };
  await act(buyer, decision, 403);
  const restored = (await act(host, { ...decision, action: 'reject-offer' })).items[0];
  assert.equal(restored.paise, 80000);
  await act(buyer, offer, 409);
  const custom = await act(buyer, { ...offer, quote: restored.quote, custom: true, amount: '720' });
  await act(host, decision, 409);
  await act(host, { ...decision, quote: custom.items[0].quote });
  const paid = await act(buyer, { action: 'pay', amount: 72000 });
  assert.equal(paid.groupCart.lines[0].paise, 72000);
});

test('listed rooms without a pickup time accept buyers until the order deadline', async () => {
  const host = await register('DeliveryHost');
  const buyer = await register('DeliveryBuyer');
  const { room } = await request('rooms', host, { area: 'East', pickup: 'Lobby', store: 'Blinkit', listed: true, orderMinutes: 15 });
  assert.equal(room.placementDeadline - room.created, 900000);
  assert.equal(room.canJoin, true);
  assert.equal((await request('nearby?area=East', buyer)).rooms[0].id, room.id);
  const joined = await request('rooms/' + room.id, buyer, {action:'join'});
  assert.deepEqual(joined.room.delivery, {});
});

test('legacy frontend paths redirect to the main room with the invitation intact', async () => {
  for (const path of ['/stitch-frontend/', '/neubrutalism-frontend/', '/stitch-frontend/index.html']) {
    const response = await handleWeb(new Request('http://localhost' + path + '?room=abc'));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/?room=abc');
  }
});

test('only the account that posted a request can withdraw it', async () => {
  const owner = await register('Star');
  const other = await register('Miks');
  const { id } = await request('requests', owner, { area: 'Central', store: 'Blinkit' });
  const nearby = await request('nearby?area=Central', other);
  assert.equal(nearby.requests.find(entry => entry.id === id).mine, false);
  await request('requests/withdraw', other, { id }, 404);
  await request('requests/withdraw', owner, { id });
});
