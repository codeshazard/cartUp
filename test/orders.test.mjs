import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutAmount, decide, orderAction, orderView, roomClosed, supportCases, updateOrder } from '../server/orders/order.mjs';

const host = { id: 'h', name: 'Host' };
const buyer = { id: 'b', name: 'Buyer' };
const other = { id: 'c', name: 'Other' };
const minute = 60_000;
const hour = 60 * minute;
const proof = { action: 'proof', shareUrl: 'https://www.swiggy.com/orders/123' };
const pay = { action: 'pay', amount: 1500 };
const lock = { action: 'lock' };

test('pickup cutoff blocks checkout, caps proof time and refunds exactly once', () => {
  const open = cart();
  open.pickupEnds = 2 * minute;
  assert.throws(() => orderAction(open, buyer, pay, open.pickupEnds), /closed/);
  assert.equal(open.payments.length, 0);
  const room = paid();
  room.pickupEnds = 2 * minute;
  orderAction(room, host, lock, minute);
  assert.equal(room.deadline, room.pickupEnds);
  const confirmed = structuredClone(room);
  orderAction(confirmed, host, proof, room.deadline - 1);
  updateOrder(confirmed, hour);
  assert.equal(confirmed.stage, 'placed');
  assert.throws(() => orderAction(room, host, proof, room.deadline), /window has ended/);
  updateOrder(room, hour);
  assert.equal(room.closeReason, 'pickup-timeout');
  assert.equal(room.payments[0].refund, 1500);
});

test('a repeated checklist entry cannot confirm pickup', () => {
  const room = placed();
  assert.throws(() => orderAction(room, host, { action: 'handoff', buyer: buyer.id,
    checkedItems: ['milk', 'tea', 'tea'], code: room.payments[0].code }, hour), /Check every item/);
  assert.equal(room.payments[0].status, 'Held');
});

function cart() {
  return {
    created: 0, store: 'Instamart', hostId: host.id, stage: 'open', payments: [],
    items: [
      { id: 'milk', status: 'Agreed', buyer: buyer.id, paise: 1000, quantity: 2 },
      { id: 'tea', status: 'Agreed', buyer: buyer.id, paise: 500, quantity: 1 }
    ]
  };
}

function paid() {
  const room = cart();
  orderAction(room, buyer, pay, minute);
  return room;
}

function placed() {
  const room = paid();
  orderAction(room, host, lock, 2 * minute);
  orderAction(room, host, proof, room.deadline - 1);
  assert.equal(room.stage, 'placed');
  return room;
}

test('payment requires agreed line totals and rejects stale or duplicate checkout', () => {
  const room = cart();
  room.items[0].status = 'Quoted';
  assert.throws(() => orderAction(room, buyer, pay, minute), /Agree to every/);
  room.items[0].status = 'Agreed';
  assert.equal(checkoutAmount(room, buyer), 1500);
  assert.throws(() => orderAction(room, buyer, { ...pay, amount: 1000 }, minute), /latest total/);
  assert.equal(room.payments.length, 0);
  orderAction(room, buyer, pay, minute);
  assert.throws(() => orderAction(room, buyer, pay, minute), /already paid/);
  assert.equal(room.payments.length, 1);
  assert.equal(room.payments[0].status, 'Held');
});

test('only the host can lock and every participating buyer must pay', () => {
  const room = paid();
  room.items.push({ ...room.items[1], id: 'bread', buyer: other.id });
  assert.throws(() => orderAction(room, host, lock, minute), /Every buyer/);
  orderAction(room, other, { action: 'pay', amount: 500 }, minute);
  assert.throws(() => orderAction(room, buyer, lock, minute), /Only the host/);
  orderAction(room, host, lock, minute);
  assert.equal(room.stage, 'locked');
  assert.equal(room.deadline, 3 * minute);
  updateOrder(room, room.deadline);
  assert.deepEqual(room.payments.map(p => p.refund), [1500, 500]);
});

for (const [scenario, lockTime, deadline, reason] of [
  ['open cart', null, 30 * minute, 'placement-timeout'],
  ['proof window', minute, 3 * minute, 'proof-timeout'],
  ['late lock', 29 * minute, 30 * minute, 'placement-timeout']
]) {
  test(scenario + ' expires exactly at the deadline and fully refunds once', () => {
    const room = paid();
    if (lockTime) {
      orderAction(room, host, lock, lockTime);
      assert.equal(room.deadline, deadline);
    }
    updateOrder(room, deadline - 1);
    assert.equal(room.payments[0].status, 'Held');
    assert.throws(() => orderAction(room, host, lockTime ? proof : lock, deadline), { status: 409 });
    assert.equal(roomClosed(room), true);
    assert.equal(room.closeReason, reason);
    const { payout, refund, status } = room.payments[0];
    assert.deepEqual([payout, refund, status], [0, 1500, 'Refunded']);
    const snapshot = structuredClone(room);
    updateOrder(room, deadline + hour);
    assert.deepEqual(room, snapshot);
  });
}

test('pickup requires all items and the buyer code, then pays out once', () => {
  const room = placed();
  const { code } = orderView(room, buyer).payments[0];
  assert.match(code, /^\d{6}$/);
  const pickup = { action: 'handoff', buyer: buyer.id, code, checkedItems: ['milk', 'tea'] };
  assert.throws(() => orderAction(room, host, { ...pickup, checkedItems: ['tea'] }, hour), /Check every/);
  assert.match(orderAction(room, host, { ...pickup, code: '000000' }, hour), /did not match/);
  assert.equal(roomClosed(room), false);
  orderAction(room, host, pickup, hour);
  assert.equal(room.payments[0].payout, 1500);
  assert.equal(roomClosed(room), true);
  assert.throws(() => orderAction(room, host, pickup, hour), /previous decision/);
});

const report = { action: 'report', note: 'Missing tea' };
const proposal = { amount: 1000, note: 'Refund tea' };

test('the other party can accept a partial refund proposal', () => {
  const room = placed();
  orderAction(room, buyer, report, hour);
  orderAction(room, host, { action: 'propose', buyer: buyer.id, ...proposal }, hour);
  const agree = { action: 'agree', ...proposal };
  assert.throws(() => orderAction(room, host, { ...agree, buyer: buyer.id }, hour), /latest proposal/);
  orderAction(room, buyer, agree, hour);
  const payment = room.payments[0];
  assert.equal(payment.report.status, 'resolved');
  assert.equal(payment.payout, 1000);
  assert.equal(payment.refund, 500);
  assert.equal(roomClosed(room), true);
});

test('unresolved reports reach support after exactly twelve hours', () => {
  const room = placed();
  orderAction(room, buyer, report, hour);
  updateOrder(room, 13 * hour - 1);
  assert.equal(supportCases(room).length, 0);
  updateOrder(room, 13 * hour);
  assert.equal(supportCases(room).length, 1);
  const decision = { buyer: buyer.id, amount: 0, note: 'Refund order' };
  decide(room, decision);
  assert.equal(room.payments[0].refund, 1500);
  assert.equal(supportCases(room).length, 0);
  assert.throws(() => decide(room, decision), /no longer waiting/);
});

test('ordinary reports close three hours after pickup window, safety reports escalate immediately', () => {
  const room = placed();
  room.pickupEnds = hour;
  orderAction(structuredClone(room), buyer, report, 4 * hour);
  assert.throws(() => orderAction(room, buyer, report, 4 * hour + 1), /window has ended/);
  orderAction(room, buyer, { ...report, safety: true }, 4 * hour + 1);
  assert.equal(supportCases(room).length, 1);
});

test('delivery estimates never start pickup or settle a payment', () => {
  const room = placed();
  room.delivery = {};
  assert.equal(orderView(room, buyer).payments[0].code, undefined);
  assert.throws(() => orderAction(room, buyer, { action: 'ready', minutes: 15 }, hour));
  assert.throws(() => orderAction(room, host, { action: 'handoff' }, hour), /Confirm delivery/);
  orderAction(room, host, { action: 'eta', minutes: 15 }, hour);
  orderAction(room, host, { action: 'dispatch' }, hour);
  updateOrder(room, 2 * hour);
  assert.equal(room.payments[0].status, 'Held');
  assert.equal(room.pickupEnds, undefined);
  orderAction(room, host, { action: 'ready', minutes: 15 }, 2 * hour);
  const until = 2 * hour + 15 * minute;
  assert.equal(room.pickupEnds, until);
  assert.equal(orderView(room, buyer).payments[0].code, room.payments[0].code);
  assert.throws(() => orderAction(room, host, { action: 'store-cancelled' }, until));
  orderAction(room, buyer, { action: 'pickup-response', response: 'Needs more time' }, until + minute);
  assert.equal(room.payments[0].status, 'Held');
  orderAction(room, host, { action: 'extend', minutes: 10, until }, until + minute);
  assert.equal(room.pickupEnds, until + 11 * minute);
  assert.throws(() => orderAction(room, host, { action: 'extend', minutes: 10, until }, until + minute));
  orderAction(room, buyer, { action: 'pickup-response', response: 'On my way' }, until + minute);
  orderAction(room, host, { action: 'handoff', buyer: buyer.id, code: room.payments[0].code, checkedItems: ['milk','tea'] }, until + 2 * minute);
  assert.equal(roomClosed(room), true);
});

test('store cancellation refunds held payments once before arrival', () => {
  const room = placed();
  room.delivery = {};
  const cancel = { action: 'store-cancelled' };
  assert.throws(() => orderAction(room, buyer, cancel, hour));
  orderAction(room, host, cancel, hour);
  assert.equal(room.payments[0].refund, 1500);
  assert.equal(roomClosed(room), true);
  assert.throws(() => orderAction(room, host, cancel, hour));
});

test('uncollected reports require an expired pickup window and leave payment held', () => {
  const room = placed();
  room.delivery = {};
  orderAction(room, host, { action: 'ready', minutes: 10 }, hour);
  const action = { action: 'uncollected', buyer: buyer.id };
  assert.throws(() => orderAction(room, host, action, room.pickupEnds - 1));
  orderAction(room, host, action, room.pickupEnds);
  assert.equal(room.payments[0].report.status, 'open');
  assert.equal(room.payments[0].status, 'Held');
});
