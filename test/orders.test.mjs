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
  updateOrder(room,hour+30*minute-1);
  assert.equal(room.payments[0].payout,0);
  updateOrder(room,hour+30*minute);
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
  assert.equal(roomClosed(room),false);
  updateOrder(room,until+32*minute);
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

import { issueAction } from '../server/orders/issues.mjs';
const claim = { action:'issue-open', category:'Missing', note:'One missing', lines:[{id:'milk',quantity:1}] };
test('item claims use agreed line totals, require damage proof and prevent duplicate claims', () => {
  const room = placed();
  assert.throws(()=>orderAction(room,buyer,{...claim,category:'Damaged'},hour),/photo/);
  assert.throws(()=>orderAction(room,other,claim,hour),/payment/);
  orderAction(room,buyer,claim,hour);
  assert.equal(room.payments[0].issues[0].amount,500);
  assert.throws(()=>orderAction(room,buyer,claim,hour),/quantities/);
  assert.equal(orderView(room,host).payments[0].remaining[0].quantity,1);
});
test('unaffected pickup pays only the undisputed balance and admin cannot over-refund', () => {
  const room = placed(), p = room.payments[0];
  orderAction(room,buyer,claim,hour);
  orderAction(room,host,{action:'handoff',buyer:'b',code:p.code,checkedItems:['milk','tea']},hour);
  assert.equal(p.payout,0);
  updateOrder(room,hour+30*minute);
  assert.equal(p.payout,1000);
  assert.equal(p.status,'Held');
  updateOrder(room,2*hour);
  const c = p.issues[0];
  assert.equal(c.status,'Support review');
  const decision = {action:'issue-decide',issue:c.id,version:c.history.length,note:'Confirmed',refund:500};
  assert.throws(()=>issueAction(room,p,'Support',{...decision,refund:501},2*hour),/exceeds/);
  issueAction(room,p,'Support',decision,2*hour);
  assert.equal(p.refund,500);
  assert.equal(p.payout,1000);
  assert.ok(roomClosed(room));
  assert.throws(()=>issueAction(room,p,'Support',decision,2*hour));
});
test('after-pickup private case is hidden from host and paid amount stays on record', () => {
  const room = placed(), p = room.payments[0];
  orderAction(room,host,{action:'handoff',buyer:'b',code:p.code,checkedItems:['milk','tea']},hour);
  assert.throws(()=>orderAction(room,buyer,claim,5*hour),/window/);
  orderAction(room,buyer,{...claim,category:'Safety'},5*hour);
  const c=p.issues[0];
  assert.equal(orderView(room,host).payments[0].issues.length,0);
  assert.throws(()=>orderAction(room,host,{action:'issue-message',buyer:'b',issue:c.id,note:'test'},5*hour));
  assert.throws(()=>issueAction(room,p,'Support',{action:'issue-decide',issue:c.id,version:1,refund:300,note:'Verified'},5*hour));
  issueAction(room,p,'Support',{action:'issue-decide',issue:c.id,version:1,refund:0,note:'Verified'},5*hour);
  assert.equal(p.payout,1500);
  assert.equal(p.refund,0);
});
test('vendor rejection requires proof and buyer consent, and leaves escalation available',()=>{
  const room = placed(), p = room.payments[0];
  orderAction(room,buyer,claim,hour);
  const c=p.issues[0];
  const send = (role,action,extra={}) => issueAction(room,p,role,{issue:c.id,version:c.history.length,action,...extra},hour,photo=>photo==='test');
  send('Host','issue-contact');
  assert.throws(()=>send('Host','issue-result',{outcome:'Rejected',note:'Rejected'}));
  send('Host','issue-result',{outcome:'Rejected',note:'Rejected',photo:'test'});
  assert.equal(c.status,'Buyer review');
  assert.equal(p.status,'Held');
  send('Buyer','issue-escalate');
  assert.equal(c.status,'Support review');
});

function collectTestOrder() {
  const room = placed();
  orderAction(room,host,{action:'handoff',buyer:'b',code:room.payments[0].code,checkedItems:['milk','tea']},hour);
  return room;
}
test('only the buyer can release early, ending standard protection exactly once',()=>{
  const room=collectTestOrder(), p=room.payments[0];
  const release={action:'release-payment',amount:1500,buyer:'b'};
  assert.throws(()=>orderAction(room,host,release,hour));
  orderAction(room,buyer,release,hour+minute);
  assert.equal(p.payout,1500);
  assert.throws(()=>orderAction(room,buyer,release,hour+minute));
  assert.throws(()=>orderAction(room,buyer,claim,hour+minute),/window/);
  updateOrder(room,3*hour);
  assert.equal(p.ledger.filter(row=>row.label==='Released to host').length,1);
});
test('partial refund requires host confirmation and only the remainder reaches mediation',()=>{
  const room=collectTestOrder(),p=room.payments[0];
  orderAction(room,buyer,claim,hour+minute);
  const c=p.issues[0];
  const send=(role,action,extra={})=>issueAction(room,p,role,{issue:c.id,version:c.history.length,action,...extra},hour+2*minute,()=>true);
  send('Host','issue-contact');
  send('Host','issue-result',{outcome:'Partial refund',note:'Store approved',refund:300,photo:'proof'});
  assert.equal(p.refund,0);
  assert.throws(()=>send('Buyer','issue-accept'));
  assert.throws(()=>send('Buyer','issue-refund',{refund:300}));
  assert.throws(()=>send('Host','issue-refund',{refund:500}));
  send('Host','issue-refund',{refund:300});
  assert.throws(()=>send('Host','issue-refund',{refund:300}));
  assert.equal(p.refund,300);
  assert.equal(orderView(room,buyer).payments[0].disputed,200);
  assert.equal(orderView(room,buyer).payments[0].protectedAmount,1000);
  send('Buyer','issue-escalate');
  updateOrder(room,2*hour);
  assert.equal(p.payout,1000);
  assert.throws(()=>issueAction(room,p,'Support',{issue:c.id,version:c.history.length,action:'issue-decide',refund:201,note:'Review'},2*hour));
  issueAction(room,p,'Support',{issue:c.id,version:c.history.length,action:'issue-decide',refund:100,note:'Review'},2*hour);
  assert.deepEqual([p.payout,p.refund],[1100,400]);
});
test('full refund closes only affected claim and expiry preserves refunded money',()=>{
  const room=collectTestOrder(),p=room.payments[0];
  orderAction(room,buyer,claim,hour+30*minute-1);
  const c=p.issues[0];
  const send=(action,extra={})=>issueAction(room,p,'Host',{issue:c.id,version:c.history.length,action,...extra},2*hour,()=>true);
  updateOrder(room,hour+30*minute);
  assert.equal(p.payout,1000);
  send('issue-contact');
  send('issue-result',{outcome:'Full refund',note:'Ok',photo:'proof'});
  send('issue-refund',{refund:500});
  assert.throws(()=>send('issue-refund',{refund:500}));
  assert.deepEqual([p.payout,p.refund,c.status],[1000,500,'Resolved']);
  assert.throws(()=>orderAction(collectTestOrder(),buyer,claim,hour+30*minute),/window/);
});

test('host disputes require no items and reserve only funds outside existing claims',()=>{
  const room=placed(), p=room.payments[0];
  orderAction(room,buyer,claim,hour);
  orderAction(room,buyer,{action:'issue-open',category:'Host conduct',reason:'Refused handover',note:'Private'},hour);
  const c=p.issues[1];
  assert.equal(c.amount,1000);
  assert.equal(orderView(room,buyer).payments[0].code,undefined);
  assert.equal(orderView(room,host).payments[0].issues.length,1);
  const decision={action:'issue-decide',issue:c.id,version:1,refund:600,note:'Partial handover'};
  assert.throws(()=>orderAction(room,host,{...decision,buyer:'b'},hour));
  assert.throws(()=>issueAction(room,p,'Support',{...decision,refund:1001},hour));
  issueAction(room,p,'Support',decision,hour);
  assert.deepEqual([p.payout,p.refund,orderView(room,buyer).payments[0].disputed],[400,600,500]);
  assert.throws(()=>issueAction(room,p,'Support',decision,hour));
  updateOrder(room,2*hour);
  const otherCase=p.issues[0];
  issueAction(room,p,'Support',{...decision,issue:otherCase.id,version:otherCase.history.length,refund:500},2*hour);
  assert.deepEqual([p.payout,p.refund],[400,1100]);
});
test('behaviour reports do not block collection and financial disputes survive expiry',()=>{
  const room=placed(),p=room.payments[0];
  orderAction(room,buyer,{action:'issue-open',category:'Host conduct',reason:'Behaviour',note:'Rude'},hour);
  assert.equal(p.issues[0].amount,0);
  assert.equal(orderView(room,buyer).payments[0].code,p.code);
  orderAction(room,host,{action:'handoff',buyer:'b',code:p.code,checkedItems:['milk','tea']},hour);
  orderAction(room,buyer,{action:'issue-open',category:'Payment',note:'Incorrect charge'},hour+minute);
  updateOrder(room,2*hour);
  assert.equal(p.payout,0);
  issueAction(room,p,'Support',{action:'issue-decide',issue:p.issues[1].id,version:1,refund:1500,note:'Verified'},2*hour);
  assert.deepEqual([p.payout,p.refund],[0,1500]);
});

test('withdrawal cannot release funds outside the support split before handoff',()=>{
  const room=placed(),p=room.payments[0];
  orderAction(room,buyer,claim,hour);
  orderAction(room,buyer,{action:'issue-open',category:'Payment',note:'Wrong charge'},hour);
  const decision={action:'issue-decide',issue:p.issues[1].id,version:1,refund:400,note:'Reviewed'};
  issueAction(room,p,'Support',decision,hour);
  orderAction(room,buyer,{action:'issue-withdraw',issue:p.issues[0].id,version:1},hour);
  assert.deepEqual([p.payout,p.refund,p.status],[600,400,'Held']);
  assert.equal(orderView(room,buyer).payments[0].disputed,500);
  issueAction(room,p,'Support',{...decision,issue:p.issues[2].id,refund:500},hour);
  assert.deepEqual([p.payout,p.refund],[600,900]);
});

test('uncollected and safety reports can coexist in either order',()=>{
  for(const before of [true,false]){
    const room=placed(),p=room.payments[0];
    room.delivery={readyAt:hour-1,until:hour};
    const safety={action:'issue-open',category:'Safety',note:'Private'};
    if(before) orderAction(room,buyer,safety,hour);
    orderAction(room,host,{action:'uncollected',buyer:'b'},hour);
    if(!before) orderAction(room,buyer,safety,hour);
    assert.ok(!JSON.stringify(orderView(room,host)).includes('Private'));
    assert.equal(p.issues.find(c=>c.category==='Safety').amount,0);
    assert.throws(()=>orderAction(room,buyer,safety,hour),/already open/);
  }
});

test('two defects on separate units share the exact odd-paise line total',()=>{
  const room=placed(),p=room.payments[0];
  room.items[0].paise++;p.amount++;
  orderAction(room,buyer,claim,hour);
  orderAction(room,buyer,{...claim,category:'Quantity'},hour);
  assert.deepEqual(p.issues.map(c=>c.amount),[501,500]);
  assert.throws(()=>orderAction(room,buyer,{...claim,category:'Other'},hour),/quantities/);
  assert.deepEqual(orderView(room,buyer).payments[0].remaining,[{id:'tea',quantity:1}]);
});

for (const [credit,route] of [[500,'refund'],[300,'refund'],[700,'refund'],[300,'review']]) {
  test('store credit '+credit+' paise / '+route+' stays separate from held cash',()=>{
    const room=collectTestOrder(), p=room.payments[0];
    orderAction(room,buyer,claim,hour+minute);
    const c=p.issues[0];
    const send=(role,action,extra={})=>issueAction(room,p,role,{issue:c.id,version:c.history.length,action,...extra},hour+minute,photo=>photo==='receipt');
    send('Host','issue-contact');
    const result={outcome:'Store credit',credit,creditAction:route,note:'Vendor response',photo:'receipt'};
    assert.throws(()=>send('Host','issue-result',{...result,credit:0}));
    assert.throws(()=>send('Host','issue-result',{...result,photo:''}));
    send('Host','issue-result',result);
    assert.equal(c.vendor.credit,credit);
    assert.equal(p.refund,0);
    assert.throws(()=>send('Buyer','issue-accept'));
    if(route==='review'){
      assert.equal(c.status,'Support review');
      assert.throws(()=>send('Host','issue-refund',{refund:300}));
      send('Support','issue-decide',{refund:200,note:'Reviewed'});
    } else {
      const refund=Math.min(credit,500);
      assert.throws(()=>send('Host','issue-refund',{refund:refund+1}));
      send('Host','issue-refund',{refund});
      assert.throws(()=>send('Host','issue-refund',{refund}));
      if(refund<500){
        assert.equal(orderView(room,buyer).payments[0].disputed,500-refund);
        send('Buyer','issue-accept');
      }
    }
    updateOrder(room,2*hour);
    assert.equal(p.refund,route==='review'?200:Math.min(credit,500));
    assert.equal(p.payout+p.refund,p.amount);
  });
}
