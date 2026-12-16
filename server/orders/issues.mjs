import { randomUUID } from 'node:crypto';

const hour = 3600000;
function requireCase(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 409 });
}
const noteOf = data => {
  const text = typeof data.note === 'string' && data.note.trim();
  requireCase(text && text.length <= 500, 'Enter a note up to 500 characters.');
  return text;
};
const active = issue => !['Resolved', 'Withdrawn'].includes(issue.status);
const open = p => (p.issues || []).filter(active);
export function disputed(p) {
  return open(p).reduce((sum, i) => sum + (i.adjustment ? 0 : i.amount - (i.refund || 0)), 0);
}
function available(p) {
  return Math.max(0,p.amount - (p.payout || 0) - (p.refund || 0) - disputed(p));
}
export function reserveRemainder(p,now,category) {
  const amount = available(p);
  requireCase(amount > 0, 'No unreserved funds remain.');
  const c = { id:randomUUID(), category, reason:category, orderCase:true, financial:true,
    amount, lines:[], history:[] };
  event(c,'System',category,now,'Support review');
  (p.issues ||= []).push(c);
}
export function pickupItems(room, p) {
  if (p.issues?.some(c => c.orderCase && c.amount)) return [];
  return room.items.filter(i => i.buyer === p.buyer && i.status === 'Agreed').map(i => {
    const excluded = (p.issues || []).filter(c => c.status !== 'Withdrawn' && (active(c) || c.refund === c.amount))
      .flatMap(c => c.lines).reduce((n,l) => n + (l.id === i.id ? l.quantity : 0),0);
    return { ...i, quantity: i.quantity - excluded };
  }).filter(i => i.quantity);
}
function event(c, actor, text, at, status = c.status, wait = 0) {
  c.history.push({ actor, text, at });
  if (status !== c.status || wait) {
    c.status = status;
    c.deadline = wait ? at + wait : null;
  }
}
export function advanceCases(p, now) {
  for (const c of open(p)) {
    if (c.deadline && now >= c.deadline)
      event(c, 'System', 'Response deadline passed', c.deadline, 'Support review');
  }
}
export function protectedBalance(p) {
  return p.protectUntil && !p.releasedAt ? p.amount - disputed(p) - (p.refund || 0) : 0;
}
function record(p, at, label, amount) {
  if (amount > 0) (p.ledger ||= []).push({ at, label, amount });
}
function reconcile(p, now) {
  const reserved = disputed(p);
  const refund = (p.issues || []).reduce((s,c) => s + (!c.adjustment && c.refund || 0), 0);
  // Without a handoff only explicit case decisions can authorize payout.
  const allocated = (p.issues || []).reduce((sum,c)=>sum+(c.hostShare || 0),0);
  const payout = p.handoffAt && (!p.protectUntil || p.releasedAt)
    ? p.amount - reserved - refund : Math.max(allocated,p.payout || 0);
  requireCase(payout + reserved + refund <= p.amount, 'Settlement exceeds the payment.');
  requireCase(payout >= (p.payout || 0) && refund >= (p.refund || 0), 'Payment balance changed. Refresh the order.');
  record(p,now,'Released to host',payout - (p.payout || 0));
  p.refund = refund;
  p.payout = payout;
  if (!reserved && payout + refund === p.amount) {
    p.status = !refund ? 'Paid to host' : refund === p.amount ? 'Refunded' : 'Partially refunded';
  }
}
export function releasePayment(p, now, early = false) {
  if (early) requireCase(protectedBalance(p) > 0 && now < p.protectUntil, 'Protection has already ended or no balance is available.');
  if (!p.protectUntil || p.releasedAt || (!early && now < p.protectUntil)) return;
  p.releasedAt = early ? now : p.protectUntil;
  p.releaseReason = early ? 'Buyer confirmed' : 'Protection expired';
  reconcile(p,p.releasedAt);
}
export function collected(room, p, now) {
  p.handoffAt = now;
  p.protectUntil = now + hour/2;
  reconcile(p,now);
}
function transfer(p,c,amount,actor,now) {
  requireCase(Number.isSafeInteger(amount) && amount >= 0 && amount <= c.amount - (c.refund || 0), 'Refund exceeds the affected amount.');
  c.refund = (c.refund || 0) + amount;
  if (c.adjustment) p.adjustmentRefund = (p.adjustmentRefund || 0) + amount;
  record(p,now,actor + (c.adjustment ? ' · support adjustment' : ' · buyer refund'),amount);
}
function settleIssue(room, p, c, amount, text, actor, now) {
  if (c.orderCase && c.amount) {
    requireCase(actor === 'Support' && c.amount <= p.amount - (p.payout || 0) - (p.refund || 0) - (disputed(p) - c.amount),
      'Review the remaining held balance.');
    requireCase(Number.isSafeInteger(amount) && amount >= 0 && amount <= c.amount, 'Refund exceeds the affected amount.');
    p.adminAllocated = true;
    if (p.protectUntil && !p.releasedAt) {
      p.releasedAt = now;
      p.releaseReason = 'Support settlement';
    }
    c.hostShare = c.amount - amount;
  }
  if (!c.orderCase && p.adminAllocated && !p.handoffAt && actor === 'Support')
    c.hostShare = c.amount - (c.refund || 0) - amount;
  transfer(p,c,amount,actor,now);
  event(c, actor, text, now, 'Resolved');
  if (!c.adjustment && (!c.orderCase || c.amount)) reconcile(p,now);
  if (!p.handoffAt && p.adminAllocated && available(p)) reserveRemainder(p,now,'Unconfirmed pickup balance');
}
export function issueAction(room, p, role, data, now, validImage) {
  const host = role === 'Host', buyer = role === 'Buyer';
  requireCase(room.stage === 'placed' && p, 'This order cannot receive a new item decision.');
  const issues = p.issues ||= [];
  const attach = () => {
    requireCase(validImage(data.photo) && data.photo.length <= 200000, 'Attach a valid, smaller photo.');
    const key = randomUUID();
    (room.evidence ||= {})[key] = data.photo;
    return key;
  };
  if (data.action === 'issue-open') {
    requireCase(buyer && issues.length < 30, 'Only a buyer can open a case. Limit 30 per order.');
    const privateCase = ['Safety','Host conduct','Payment'].includes(data.category);
    if (privateCase) {
      const reason = data.category === 'Host conduct' ? data.reason || 'Behaviour' : data.category;
      if (data.category === 'Host conduct')
        requireCase(['Behaviour','Host unavailable','Refused handover','Left early','Demanded extra money'].includes(reason),'Choose a host issue.');
      const financial = ['Host unavailable','Refused handover','Left early','Demanded extra money','Payment'].includes(reason);
      requireCase(!open(p).some(c=>c.category === data.category && c.reason === reason),
        'This case is already open. Send a message in the existing case.');
      const amount = financial && !p.report ? available(p) : 0;
      const c = { id:randomUUID(), category:data.category, reason, private:true, orderCase:true, financial, amount, lines:[], history:[] };
      if (data.photo) c.photo = attach();
      event(c,role,noteOf(data),now,'Support review');
      issues.push(c);
      return;
    }
    requireCase(!p.report && !issues.some(c=>c.orderCase && c.amount),'The held balance is already covered by a support case.');
    requireCase(['Damaged','Spoiled','Wrong item','Missing','Quantity','Quality','Pricing','Other'].includes(data.category), 'Choose an issue type.');
    const adjustment = Boolean(p.handoffAt && (!p.protectUntil || p.releasedAt || now >= p.protectUntil));
    requireCase(!adjustment && p.status === 'Held', 'The 30-minute reporting window has ended.');
    requireCase(Array.isArray(data.lines) && data.lines.length && data.lines.length <= room.items.length, 'Select affected items.');
    requireCase(!open(p).some(c=>c.category === data.category && c.history[0].text === noteOf(data) &&
      c.lines.length === data.lines.length && c.lines.every(l=>data.lines.some(i=>i?.id===l.id && i.quantity===l.quantity))),
      'Check quantities. An identical claim is already open.');
    const previous = issues.filter(c=>c.status !== 'Withdrawn').flatMap(c=>c.lines);
    const used = new Set();
    const lines = data.lines.map(line => {
      const {id,quantity} = line || {};
      const item = room.items.find(i => i.id === id && i.buyer === p.buyer && i.status === 'Agreed');
      requireCase(item && !used.has(id) && Number.isInteger(quantity) && quantity > 0 && quantity <= item.quantity, 'Check quantities. Each line can only be claimed once.');
      used.add(id);
      const claimed = previous.filter(l=>l.id === id);
      const left = item.quantity - claimed.reduce((sum,l)=>sum+l.quantity,0);
      const balance = item.paise - claimed.reduce((sum,l)=>sum+l.amount,0);
      requireCase(quantity <= left, 'Check quantities. Some units are already claimed.');
      const amount = Math.round(balance * quantity / left);
      requireCase(amount > 0, 'Select enough units for a positive claim.');
      return { id, name:item.name, quantity, amount };
    });
    const amount = lines.reduce((s,l) => s+l.amount,0);
    requireCase(amount > 0 && amount + disputed(p) + (p.refund || 0) + (p.adjustmentRefund || 0) <= p.amount, 'Invalid claim amount.');
    const c = { adjustment, afterPickup:Boolean(p.handoffAt), id:randomUUID(), category:data.category, private:privateCase, lines, amount, history:[] };
    if (data.photo || ['Damaged','Spoiled','Wrong item','Quality'].includes(data.category)) c.photo = attach();
    event(c, role, noteOf(data), now, 'Awaiting host', hour/2);
    if (p.handoffAt && !p.originalSettlement && p.status !== 'Held')
      p.originalSettlement = { payout:p.payout, refund:p.refund };
    issues.push(c);
    return;
  }
  const c = issues.find(i => i.id === data.issue);
  requireCase(c && active(c) && !(host && c.private), 'This case is unavailable.');
  const reviewing = c.status === 'Support review';
  if (data.action === 'issue-message') {
    requireCase(c.history.length < 100, 'Message limit reached.');
    return event(c, role, noteOf(data), now);
  }
  requireCase(data.version === c.history.length, 'Review the latest case update first.');
  if (role === 'Support') {
    requireCase(reviewing && data.action === 'issue-decide', 'Only escalated cases can be decided.');
    return settleIssue(room,p,c,data.refund,noteOf(data),role,now);
  }
  requireCase(!reviewing, 'Support is reviewing this case.');
  if (data.action === 'issue-escalate') return event(c,role,'Requested mediation',now,'Support review');
  if (buyer && data.action === 'issue-withdraw' && !c.vendor)
  {
    event(c,role,'Complaint withdrawn',now,'Withdrawn');
    if (!c.adjustment) reconcile(p,now);
    if (!p.handoffAt && issues.some(i=>i.orderCase && i.amount) && available(p))
      reserveRemainder(p,now,'Unconfirmed pickup balance');
    return;
  }
  if (host && data.action === 'issue-refund') {
    const balance = c.amount - (c.refund || 0);
    requireCase(c.vendor && !c.adjustment && data.refund > 0 && data.refund <= balance &&
      (c.vendor.refund ? data.refund === c.vendor.refund && !c.refund : true), 'Review the outstanding refund.');
    transfer(p,c,data.refund,role,now);
    const complete = c.refund === c.amount;
    event(c,role,'Sent simulated refund ₹' + (data.refund/100).toFixed(2),now,
      complete ? 'Resolved' : 'Buyer review',complete ? 0 : 12*hour);
    reconcile(p,now);
    return;
  }
  if (buyer && data.action === 'issue-accept' && c.vendor) {
    requireCase((c.refund || 0) >= c.vendor.refund, 'Wait for the host to send the refund or request support.');
    return settleIssue(room,p,c,0,'Accepted vendor outcome',role,now);
  }
  requireCase(host && !c.vendor, 'Waiting for buyer review.');
  if (data.action === 'issue-ack' && c.status === 'Awaiting host')
    return event(c,role,'Acknowledged',now,'Contact vendor',Math.max(1,c.deadline-now));
  if (data.action === 'issue-contact' && c.status !== 'Vendor contacted')
    return event(c,role,'Vendor contacted',now,'Vendor contacted',24*hour);
  requireCase(data.action === 'issue-result' && c.status === 'Vendor contacted', 'Record vendor contact first.');
  const outcome = data.outcome;
  requireCase(['Full refund','Partial refund','Replacement','Store credit','Rejected'].includes(outcome), 'Choose a vendor outcome.');
  if (outcome === 'Store credit') {
    const credit = data.credit;
    requireCase(Number.isSafeInteger(credit) && credit > 0 && credit <= 9999999, 'Enter the store credit in rupees, up to ?99,999.99.');
    requireCase(['refund','review'].includes(data.creditAction), 'Choose how to handle the credit.');
    const review = data.creditAction === 'review';
    const note = noteOf(data);
    // Vendor credit stays outside CartUp. Only the matching held amount can move.
    c.vendor = { outcome, credit, refund:review ? 0 : Math.min(credit,c.amount), photo:attach() };
    event(c,role,'Store credit ?'+(credit/100).toFixed(2)+' ? '+note,now,
      review ? 'Support review' : 'Awaiting host refund',review ? 0 : 12*hour);
    return;
  }
  const refund = outcome === 'Full refund' ? c.amount : outcome === 'Partial refund' ? data.refund : 0;
  requireCase(Number.isInteger(refund) && (outcome !== 'Partial refund' || (refund > 0 && refund < c.amount)), 'Enter a partial amount below the affected total.');
  c.vendor = { outcome, refund, photo:attach() };
  event(c,role,outcome + ' · ' + noteOf(data),now,refund ? 'Awaiting host refund' : 'Buyer review',12*hour);
}
