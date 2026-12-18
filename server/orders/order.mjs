import { reserveRemainder, releasePayment, protectedBalance, advanceCases, collected, disputed, issueAction, pickupItems } from './issues.mjs';
import { randomInt } from 'node:crypto';

const hour = 3600000;
export const placementDeadline = room => Math.min(room.created + (room.orderMinutes ?? 30) * 60000, room.delivery ? Infinity : room.pickupEnds ?? Infinity);
export const roomClosed = room => room.stage === 'expired' || (room.stage === 'placed' &&
  Boolean(room.payments?.length) && room.payments.every(payment => payment.status !== 'Held'));
export function validProofImage(value) {
  if (typeof value !== 'string' || value.length > 1400000) return false;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length < 24 || bytes.length > 1000000 || bytes.toString('base64') !== match[2]) return false;
  if (match[1] === 'png') {
    if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.toString('ascii', 12, 16) !== 'IHDR') return false;
    let offset = 8;
    let imageData = false;
    while (offset + 12 <= bytes.length) {
      const size = bytes.readUInt32BE(offset);
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      offset += size + 12;
      if (offset > bytes.length) return false;
      if (type === 'IDAT' && size) imageData = true;
      if (type === 'IEND') return imageData && !size && offset === bytes.length;
    }
    return false;
  }
  if (match[1] === 'jpeg') return bytes.subarray(0, 3).toString('hex') === 'ffd8ff' &&
    bytes.includes(Buffer.from([0xff, 0xda])) && bytes.subarray(-2).toString('hex') === 'ffd9';
  return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) + 8 === bytes.length && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16));
}
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const insist = (condition, message) => { if (!condition) fail(409, message); };
const isHost = (room, member) => room.hostId === member.id;
const totalFor = (room, id) => room.items.filter(item => item.buyer === id && item.status === 'Agreed')
  .reduce((sum, item) => sum + item.paise, 0);
export function checkoutAmount(room, member) {
  insist(!isHost(room, member), 'Only a buyer can pay.');
  mayEditCart(room, member.id);
  const items = room.items.filter(item => item.buyer === member.id);
  insist(items.length && items.every(item => item.status === 'Agreed'), 'Agree to every item total before paying.');
  const amount = totalFor(room, member.id);
  insist(amount > 0, 'The amount must be positive.');
  return amount;
}

export function updateOrder(room, now = Date.now()) {
  room.stage ??= 'open';
  room.payments ??= [];
  const proofExpired = room.stage === 'locked' && now >= room.deadline;
  const placementExpired = ['open', 'locked'].includes(room.stage) && now >= placementDeadline(room);
  if (proofExpired || placementExpired) {
    const placementReason = room.pickupEnds === placementDeadline(room) ? 'pickup-timeout' : 'placement-timeout';
    room.closeReason = placementExpired && (!proofExpired || room.deadline >= placementDeadline(room))
      ? placementReason : 'proof-timeout';
    if (room.stage === 'locked') room.hostFlag = 'Missed order confirmation deadline';
    room.stage = 'expired';
    for (const payment of room.payments) settle(payment, 0, now);
  }
  for (const payment of room.payments) {
    advanceCases(payment, now);
    releasePayment(payment, now);
    const report = payment.report;
    if (report?.status === 'open' && now >= report.deadline) report.status = 'escalated';
  }
}
function settle(payment, payout, now = Date.now()) {
  const ledger = payment.ledger ||= [];
  if (payout) ledger.push({at:now,label:'Released to host',amount:payout});
  if (payment.amount > payout) ledger.push({at:now,label:'Buyer refund',amount:payment.amount-payout});
  payment.payout = payout;
  payment.refund = payment.amount - payout;
  payment.status = payout === 0 ? 'Refunded' : payout === payment.amount ? 'Paid to host' : 'Partially refunded';
}
function readablePayment(payment, buyer) {
  const { code, attempts, ...fields } = payment;
  return { ...fields, ...(buyer && payment.status === 'Held' && !payment.report && !payment.handoffAt ? { code } : {}) };
}
export function orderView(room, member) {
  return {
    delivery: room.delivery, stage: room.stage, deadline: room.deadline, proof: room.proof, hostFlag: room.hostFlag,
    hostRating: room.hostRatings?.[member.id],
    payments: room.payments.filter(payment => isHost(room, member) || payment.buyer === member.id)
      .map(payment => {
        const own = payment.buyer === member.id;
        const remaining = pickupItems(room, payment);
        const view = readablePayment(payment, own && remaining.length && room.stage === 'placed' && (!room.delivery || room.delivery.readyAt != null));
        view.protectedAmount = protectedBalance(payment);
        if (payment.issues) {
          view.issues = payment.issues.filter(c => own || !c.private);
          view.supportHold = payment.issues.some(c => c.orderCase && c.amount && c.status !== 'Resolved');
          view.remaining = remaining.map(({id,quantity}) => ({id,quantity}));
          view.disputed = disputed(payment);
        }
        return view;
      })
  };
}
export function mayEditCart(room, buyer) {
  insist(room.stage === 'open', 'This room has closed its cart.');
  insist(!room.payments.some(payment => payment.buyer === buyer), 'This buyer has already paid the agreed total.');
}
function participantPayment(room, member, data) {
  const buyer = isHost(room, member) ? data.buyer : member.id;
  const payment = room.payments.find(entry => entry.buyer === buyer);
  insist(payment, 'This buyer has no simulated payment.');
  return payment;
}
function outcome(payment, amount, reason) {
  insist(Number.isInteger(amount) && amount >= 0 && amount <= payment.amount, 'Enter a payout between zero and the amount paid.');
  const note = typeof reason === 'string' ? reason.trim() : '';
  insist(note.length > 0 && note.length <= 500, 'Enter a decision or proposal note up to 500 characters.');
  return { amount, note };
}
function resolve(payment, decision) {
  settle(payment, decision.amount);
  payment.report.status = 'resolved';
  payment.report.decision = decision;
}
export function supportCases(room) {
  return room.payments.filter(payment => payment.report?.status === 'escalated').map(payment => ({
    ...readablePayment(payment, false), room: room.id, store: room.store, host: room.host, pickup: room.pickup,
    time: room.time, proof: room.proof, messages: room.messages,
    items: room.items.filter(item => item.buyer === payment.buyer)
  }));
}
export function decide(room, data) {
  const payment = room.payments.find(entry => entry.buyer === data.buyer);
  insist(payment?.report?.status === 'escalated', 'This report is no longer waiting for support.');
  resolve(payment, outcome(payment, data.amount, data.note));
}

export function orderAction(room, member, data, now = Date.now()) {
  const host = isHost(room, member);
  updateOrder(room, now);
  if (typeof data.action === 'string' && data.action.startsWith('issue-')) {
    issueAction(room, participantPayment(room,member,data), host ? 'Host' : 'Buyer', data, now, validProofImage);
    return;
  }
  switch (data.action) {
    case 'release-payment': {
      insist(!host && room.stage === 'placed', 'Only the buyer can confirm collection.');
      const p = participantPayment(room,member,data);
      insist(data.amount === protectedBalance(p), 'Review the latest protected amount.');
      releasePayment(p,now,true);
      break;
    }
    case 'pay': {
      const amount = checkoutAmount(room, member);
      insist(amount === data.amount, 'Review the latest total before paying.');
      room.payments.push({ buyer: member.id, name: member.name, amount, status: 'Held', ledger:[{at:now,label:'Payment held',amount}],
        code: String(randomInt(100000, 1000000)), attempts: 0 });
      break;
    }
    case 'lock':
      insist(host && room.stage === 'open', 'Only the host can lock an open room.');
      insist(room.payments.length > 0 && room.items.every(item => room.payments.some(payment => payment.buyer === item.buyer)),
        'Every buyer with requested items needs to pay before locking.');
      room.stage = 'locked';
      room.deadline = Math.min(now + 120000, placementDeadline(room));
      break;
    case 'rate-host': {
      insist(!host && room.stage === 'expired' && room.closeReason !== 'store-cancelled' && room.deadline && room.payments.some(payment => payment.buyer === member.id),
        'Only paid buyers can rate a missed confirmation.');
      insist(Number.isInteger(data.rating) && data.rating >= 1 && data.rating <= 5, 'Choose a rating from 1 to 5.');
      room.hostRatings ??= {};
      insist(!room.hostRatings[member.id], 'You already rated this order.');
      room.hostRatings[member.id] = data.rating;
      break;
    }
    case 'proof': {
      insist(host && room.stage === 'locked' && now < room.deadline, 'The two-minute proof window has ended.');
      if (room.store === 'Instamart') {
        let url;
        try { if (typeof data.shareUrl === 'string' && data.shareUrl.length <= 2048) url = new URL(data.shareUrl); }
        catch { /* The validation below supplies the error. */ }
        insist(url?.protocol === 'https:' && !url.username && !url.password && !url.port &&
          /^(?:[a-z0-9-]+\.)*swiggy\.com$/.test(url.hostname) && (url.pathname !== '/' || url.search),
        'Paste the HTTPS order link copied from Swiggy Instamart.');
        room.proof = { shareUrl: url.href, placedAt: now };
        room.stage = 'placed';
        break;
      }
      insist(typeof data.reference === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/.test(data.reference.trim()) && /\d/.test(data.reference),
        'Enter the order ID exactly as shown by the store. Use 3–64 letters, numbers, hyphens or underscores, including at least one number.');
      insist(validProofImage(data.image), 'Attach a valid PNG, JPEG, or WebP screenshot up to 1 MB.');
      room.proof = { reference: data.reference.trim(), image: data.image, placedAt: now };
      room.stage = 'placed';
      break;
    }
    case 'eta':
    case 'dispatch':
    case 'ready':
    case 'extend':
    case 'store-cancelled': {
      const delivery = room.delivery;
      insist(host && delivery && room.stage === 'placed' && !roomClosed(room), 'Only the host can update an active delivery.');
      const minutes = data.minutes;
      if (data.action === 'extend') {
        insist(delivery.readyAt != null && data.until === delivery.until, 'Review the latest pickup window.');
        insist([10, 15, 30].includes(minutes), 'Choose a valid extension.');
        delivery.until = Math.max(now, delivery.until) + minutes * 60000;
        for (const payment of room.payments) {
          if (payment.response === 'Needs more time') delete payment.response;
        }
      } else {
        insist(delivery.readyAt == null, 'Pickup has already started.');
        if (data.action === 'store-cancelled') {
          insist(room.payments.every(p => p.status === 'Held' && !p.report && !p.issues?.some(c => c.status !== 'Withdrawn' && c.amount)), 'Resolve existing reports through support first.');
          for (const payment of room.payments) settle(payment, 0, now);
          room.stage = 'expired';
          room.closeReason = 'store-cancelled';
          room.time = 'Store cancelled';
          break;
        }
        if (data.action === 'eta') {
          insist(Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440, 'Enter 1–1440 minutes or leave blank for unknown.');
          delivery.eta = minutes ? now + minutes * 60000 : null;
          delivery.updatedAt = now;
        } else if (data.action === 'dispatch') {
          delivery.dispatchedAt = now;
          delivery.updatedAt = now;
        } else {
          insist([10, 15, 30].includes(minutes), 'Choose a pickup duration.');
          delivery.readyAt = now;
          delivery.until = now + minutes * 60000;
          delete delivery.eta;
        }
      }
      if (delivery.readyAt != null) {
        room.pickupEnds = delivery.until;
        room.time = 'Pickup until ' + new Date(delivery.until).toLocaleString('en-IN',
          { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST';
      } else room.time = delivery.dispatchedAt ? 'Out for delivery' : 'Awaiting delivery';
      break;
    }
    case 'pickup-response': {
      insist(!host && room.stage === 'placed' && room.delivery?.readyAt != null, 'Wait for the host to confirm delivery.');
      const payment = participantPayment(room, member, data);
      insist(payment.status === 'Held' && !payment.handoffAt && !payment.report, 'Pickup is no longer pending.');
      insist(['On my way', 'Needs more time'].includes(data.response), 'Choose a pickup response.');
      payment.response = data.response;
      break;
    }
    case 'handoff': {
      insist(!room.delivery || room.delivery.readyAt != null, 'Confirm delivery before pickup.');
      insist(host && room.stage === 'placed', 'Only the host can confirm pickup after placement.');
      const payment = participantPayment(room, member, data);
      insist(payment.status === 'Held' && !payment.report && !payment.handoffAt, 'A report or previous decision already controls this payment.');
      const items = pickupItems(room, payment);
      const checked = new Set(Array.isArray(data.checkedItems) ? data.checkedItems : []);
      insist(items.length && data.checkedItems?.length === items.length && checked.size === items.length && items.every(item => checked.has(item.id)),
        'Check every item for this buyer before confirming pickup.');
      insist(payment.attempts < 8, 'Too many attempts. Use the order report to resolve pickup.');
      if (data.code !== payment.code) {
        payment.attempts++;
        return 'That code did not match.';
      }
      collected(room, payment, now);
      break;
    }
    case 'uncollected': {
      insist(host && room.delivery?.until <= now, 'Wait until the pickup window has ended.');
      const payment = participantPayment(room, member, data);
      insist(payment.status === 'Held' && !payment.handoffAt, 'This payment is already settled.');
      insist(!payment.report, 'Already reported.');
      if (payment.issues?.length) return reserveRemainder(payment,now,'Uncollected order');
      return orderAction(room, member, { action: 'report', buyer: payment.buyer, note: 'Order not collected by the pickup deadline.' }, now);
    }
    case 'report': {
      insist(room.stage === 'placed', 'Reports are available after the order is placed.');
      const payment = participantPayment(room, member, data);
      insist(!payment.report && !payment.issues?.some(c => c.status !== 'Withdrawn' && c.amount), 'This payment already has a report.');
      const note = outcome(payment, 0, data.note).note;
      const safety = data.safety === true;
      const anchor = payment.handoffAt || room.pickupEnds || room.proof.placedAt + 24 * hour;
      insist(safety || (room.delivery && payment.status === 'Held') || now <= anchor + 3 * hour, 'The three-hour reporting window has ended.');
      payment.report = { note, from: member.name, opened: now, deadline: now + 12 * hour, status: safety ? 'escalated' : 'open', messages: [] };
      break;
    }
    case 'case-message':
    case 'propose':
    case 'agree': {
      const payment = participantPayment(room, member, data);
      const report = payment.report;
      insist(report && report.status !== 'resolved', 'There is no unresolved report for this payment.');
      if (data.action === 'case-message') {
        insist(report.messages.length < 100, 'This report has reached its message limit.');
        report.messages.push({ from: member.name, note: outcome(payment, 0, data.note).note });
      } else if (data.action === 'propose') {
        insist(report.status === 'open', 'Support is reviewing this report.');
        report.proposal = { ...outcome(payment, data.amount, data.note), from: member.id };
      } else {
        const proposal = report.proposal;
        insist(report.status === 'open' && proposal && proposal.from !== member.id &&
          proposal.amount === data.amount && proposal.note === data.note, 'Review and confirm the latest proposal.');
        resolve(payment, proposal);
      }
      break;
    }
    default: fail(400, 'Unknown room action.');
  }
}
