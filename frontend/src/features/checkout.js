import { orderProgress, readiness } from './progress.js';
const $ = id => document.getElementById(id);
const money = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
function element(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function input(name, label, attributes = {}) {
  const wrapper = element('label', label);
  const control = document.createElement('input');
  Object.assign(control, { name, required: true, ...attributes });
  wrapper.append(control);
  return wrapper;
}
function amountField(payment) {
  return input('amount', 'Host receives (₹)', { type: 'number', min: '0', max: String(payment.amount / 100), step: '.01' });
}
const amountAndNote = data => ({ amount: Math.round(Number(data.amount) * 100), note: data.note });
function form(label, fields, send) {
  const node = element('form');
  node.className = 'stack';
  const button = element('button', label);
  const message = element('p');
  message.setAttribute('role', 'status');
  node.append(...fields, button, message);
  node.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = '';
    try { await send(Object.fromEntries(new FormData(node))); }
    catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; }
  });
  return node;
}
function image(proof) {
  const node = element('div');
  if (proof.shareUrl) {
    const link = element('a', 'View shared Instamart order ↗');
    link.href = proof.shareUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    node.append(link, element('p', 'Everyone in this room sees the same link. Swiggy controls which order details are visible.'));
    return node;
  }
  const screenshot = document.createElement('img');
  screenshot.className = 'proof';
  screenshot.alt = 'Merchant confirmation screenshot';
  screenshot.src = proof.image;
  node.append(element('p', 'Merchant confirmation · ' + proof.reference), screenshot);
  return node;
}
export async function proofData(file) {
  if (!file?.size || file.size > 1000000 || !['image/png','image/jpeg','image/webp'].includes(file.type)) {
    throw new Error('Choose a PNG, JPEG, or WebP screenshot up to 1 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const preview = new Image();
    preview.src = url;
    await preview.decode();
  } catch {
    throw new Error('This image could not be opened. Choose another screenshot.');
  } finally {
    URL.revokeObjectURL(url);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the screenshot.'));
    reader.readAsDataURL(file);
  });
}
﻿function choice(name, title, values) {
  const label = element('label', title);
  const select = element('select');
  select.name = name;
  for (const value of values) select.add(new Option(value, value));
  label.append(select);
  return label;
}
const photoField = title => input('photo',title,{type:'file',accept:'image/jpeg,image/png,image/webp',required:false});
async function evidence(file) {
  if (!file?.size) return;
  if (file.size > 12000000) throw Error('Choose a photo under 12 MB.');
  const original = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,1100/Math.max(original.width,original.height));
  canvas.width = Math.round(original.width*scale);
  canvas.height = Math.round(original.height*scale);
  canvas.getContext('2d').drawImage(original,0,0,canvas.width,canvas.height);
  original.close();
  for (const quality of [.84,.66,.46,.3]) {
    const src = canvas.toDataURL('image/jpeg',quality);
    if (src.length <= 200000) return src;
  }
  throw Error('Crop the image and try again.');
}
function issueForm(room,p,send) {
  const ended = p.handoffAt && (!p.protectUntil || p.releasedAt);
  const details = element('details');
  const lines = element('fieldset');
  lines.append(element('legend','Affected quantities'));
  const claimed = (p.issues || []).filter(c=>c.status !== 'Withdrawn').flatMap(c=>c.lines);
  const options = room.items.filter(i=>i.status === 'Agreed' && i.buyer === p.buyer).map(i=>{
    const previous = claimed.filter(l=>l.id===i.id);
    return {...i,quantity:i.quantity-previous.reduce((n,l)=>n+l.quantity,0),
      paise:i.paise-previous.reduce((n,l)=>n+l.amount,0)};
  }).filter(i=>i.quantity>0 && i.paise>0);
  const privateOnly = ended || !options.length || p.supportHold || p.adminAllocated || p.report;
  const total = element('strong');
  const selected = () => options.map((item,index)=>({id:item.id,quantity:Number(lines.querySelectorAll('input')[index].value)})).filter(l=>l.quantity);
  for (const i of options) lines.append(input('qty',i.name+' · '+i.quantity+' available',{type:'number',min:0,max:i.quantity,value:0}));
  lines.oninput = () => {
    total.textContent = 'Affected amount · '+money(options.reduce((sum,i,index)=>sum+Math.round(i.paise*Number(lines.querySelectorAll('input')[index].value)/i.quantity),0));
  };
  lines.oninput();
  const category = choice('category','What went wrong?', privateOnly ? ['Safety','Host conduct','Payment'] : ['Damaged','Spoiled','Wrong item','Missing','Quantity','Quality','Pricing','Other','Safety','Host conduct','Payment']);
  const reason = choice('reason','Host issue',['Behaviour','Host unavailable','Refused handover','Left early','Demanded extra money']);
  const help = element('p');
  const photo = photoField('Evidence · photo or screenshot');
  category.onchange = () => {
    const value = category.querySelector('select').value;
    const direct = ['Safety','Host conduct','Payment'].includes(value);
    lines.hidden = lines.disabled = total.hidden = direct;
    reason.hidden = value !== 'Host conduct';
    const required = ['Damaged','Spoiled','Wrong item','Quality'].includes(value);
    photo.querySelector('input').required = required;
    const financial = value === 'Payment' || (!reason.hidden && reason.querySelector('select').value !== 'Behaviour');
    const available = p.report ? 0 : p.amount - (p.payout || 0) - (p.refund || 0) - (p.disputed || 0);
    help.textContent = direct ? 'Private to support. Evidence is optional. ' +
      (!financial ? 'No payment will be frozen.' : available > 0 ? money(available)+' will be held for admin review. Pickup confirmation will pause.' : 'No held funds available. Support can still investigate.') :
      'Enter affected quantities before protection ends. Shared with the host and support. '+(required?'A photo is required.':'A photo is optional.');
  };
  reason.onchange = category.onchange;
  category.onchange();
  details.append(element('summary',privateOnly?'Contact support':'Report a problem'),
    form('Submit report',[category,reason,help,lines,total,photo,input('note','What happened?',{maxLength:500})], async data=>{
      const affected = lines.disabled ? [] : selected();
      if (!lines.disabled && !affected.length) throw Error('Select at least one affected item.');
      return send('issue-open',{lines:affected,reason:data.reason,category:data.category,note:data.note,photo:await evidence(data.photo)});
    }));
  return details;
}
function issuePanel(c,role,send) {
  const box = element('article');
  box.className = 'issue-box';
  const act = (action,extra={}) => send('issue-'+action,{issue:c.id,version:c.history.length,...extra});
  box.append(element('strong',c.category+' · '+money(c.amount)),element('h3',c.status));
  if (c.orderCase) box.append(element('p',c.reason+' · '+(c.amount ? 'Reserved for this case' : 'No payment action')));
  if (c.private) box.append(element('small','Private · buyer and support only'));
  for (const l of c.lines) box.append(element('p',l.quantity+' × '+l.name+' · '+money(l.amount)));
  const log = element('ol');
  for (const h of c.history) log.append(element('li',new Date(h.at).toLocaleString('en-IN')+' · '+h.actor+' — '+h.text));
  box.append(log);
  if (c.deadline) box.append(element('small','Escalates to support at '+new Date(c.deadline).toLocaleString('en-IN')));
  for (const vendor of [false,true]) {
    if (!(vendor ? c.vendor?.photo : c.photo)) continue;
    const preview = element('div');
    box.append(form(vendor?'View vendor proof':'View buyer evidence',[],async()=>{
      const result = await act('image',{vendor});
      const photo = element('img');
      photo.className = 'proof';
      photo.alt = vendor?'Vendor response':'Buyer evidence';
      photo.src = result.image;
      const link = element('a','Download evidence');
      link.download = 'evidence.jpg';
      link.href = result.image;
      preview.replaceChildren(photo,link);
    }),preview);
  }
  if (c.vendor?.credit) {
    box.append(element('strong','Store credit ? '+money(c.vendor.credit)),
      element('p','The credit stays in the host?s store account. Buyer refunds come from held funds.'));
  }
  if (c.status === 'Resolved' && c.amount) box.append(element('strong','Buyer refund · '+money(c.refund)+(c.orderCase?' · Host payout · '+money(c.hostShare):'')));
  if (['Resolved','Withdrawn'].includes(c.status)) return box;
  const reviewing = c.status === 'Support review';
  const remaining = c.amount - (c.refund || 0);
  if (c.refund) box.append(element('strong','Refund sent · '+money(c.refund)),element('p','Still disputed · '+money(remaining)));
  const amount = () => input('refund',c.refund?'Additional refund (₹)':'Buyer refund (₹)',{type:'number',min:0,max:remaining/100,step:'.01'});
  const note = title => input('note',title,{maxLength:500});
  if (role === 'Support' && reviewing) {
    const fields = [];
    if (remaining) {
      const field = amount();
      fields.push(field);
      if (c.orderCase) {
        const preview = element('strong');
        const control = field.querySelector('input');
        control.oninput = () => {
          preview.textContent = control.validity.valid ? 'Host receives '+money(remaining-Math.round(control.valueAsNumber*100)) : 'Enter a refund from ₹0 to '+money(remaining);
        };
        control.oninput();
        fields.push(preview);
      }
    }
    box.append(form('Record decision',[...fields,note('Reason')],d=>{
      const refund = remaining ? Math.round(Number(d.refund)*100) : 0;
      if (c.orderCase && remaining && !confirm('Settle held funds? Buyer '+money(refund)+' · Host '+money(remaining-refund))) return;
      return act('decide',{refund,note:d.note});
    }));
  }
  if (role === 'Host' && !reviewing && !c.vendor) {
    if (c.status === 'Awaiting host') box.append(form('Acknowledge',[],()=>act('ack')));
    if (c.status !== 'Vendor contacted') {
      const complaint = element('textarea');
      complaint.readOnly = true;
      complaint.setAttribute('aria-label','Complaint for vendor');
      complaint.value = c.category+' · '+c.lines.map(l=>l.quantity+' × '+l.name).join(', ')+' — '+c.history[0].text;
      box.append(element('p','Contact the store in its app. Copy this description and attach the evidence.'),complaint,
        form('Mark vendor contacted',[],()=>act('contact')));
    } else {
      const outcome = choice('outcome','Vendor response',['Full refund','Partial refund','Replacement','Store credit','Rejected']);
      const partial = amount();
      const credit = input('credit','Store credit received (?)',{type:'number',min:'0.01',max:'99999.99',step:'0.01'});
      const creditAction = choice('creditAction','How should this be handled?',[
        'Keep credit and refund buyer','Ask support to review restrictions'
      ]);
      const creditInfo = element('p');
      function previewCredit() {
        const field = credit.querySelector('input');
        const value = Math.min(remaining,Math.round(field.valueAsNumber*100));
        creditInfo.textContent = creditAction.querySelector('select').selectedIndex ?
          'Describe expiry dates or restrictions below. Funds stay held for support.' :
          field.validity.valid ? 'You keep the credit. Slide after submitting to refund '+money(value)+' from held funds. Remaining dispute ? '+money(remaining-value) :
          'Enter the credit shown on your vendor receipt. No money moves until you slide.';
      }
      credit.oninput = creditAction.onchange = previewCredit;
      outcome.onchange = () => {
        const store = outcome.querySelector('select').value === 'Store credit';
        credit.hidden = creditAction.hidden = creditInfo.hidden = !store;
        credit.querySelector('input').disabled = creditAction.querySelector('select').disabled = !store;
        previewCredit();
        partial.hidden = outcome.querySelector('select').value !== 'Partial refund';
        partial.querySelector('input').disabled = partial.hidden;
      };
      outcome.onchange();
      const proof = photoField('Vendor confirmation · required');
      proof.querySelector('input').required = true;
      box.append(form('Send outcome to buyer',[outcome,partial,credit,creditAction,creditInfo,proof,note('Vendor response details')],async d=>
        act('result',{outcome:d.outcome,credit:Math.round(Number(d.credit)*100),creditAction:creditAction.querySelector('select').selectedIndex?'review':'refund',refund:Math.round(Number(d.refund)*100),note:d.note,photo:await evidence(d.photo)})));
    }
  }
  const owed = c.vendor && c.vendor.refund > (c.refund || 0);
  if (c.vendor && !reviewing && role === 'Host') {
    const slider = value => slideControl('Send a simulated refund of '+money(value),
      'Slide to refund · '+money(value),()=>act('refund',{refund:value}));
    if (owed) {
      box.append(element('p',c.vendor.credit ? 'Keep the vendor credit and refund '+money(c.vendor.refund)+' from the held payment.' : 'Vendor confirmed '+money(c.vendor.refund)+'. Slide to send it to the buyer.'),slider(c.vendor.refund));
    } else if (!c.vendor.refund) {
      const voluntary = element('details');
      const field = amount();
      const control = field.querySelector('input');
      control.min = '0.01';
      const slot = element('div');
      control.oninput = () => {
        slot.replaceChildren();
        if (control.validity.valid) slot.append(slider(Math.round(control.valueAsNumber*100)));
      };
      voluntary.append(element('summary','Offer a voluntary refund'),element('p','This reduces your payout. Store credits are not automatically converted to cash.'),field,slot);
      box.append(voluntary);
    }
  }
  if (role === 'Buyer' && owed && !reviewing)
    box.append(element('strong','Waiting for host to send '+money(c.vendor.refund)));
  if (role === 'Buyer' && c.vendor && !reviewing && !owed) {
    const label = 'Accept outcome · '+money(c.refund || 0)+' refunded';
    box.append(element('p','Accept only after verifying any promised replacement or credit.'),
      form(label,[],()=>{if(confirm(label+' and close this case?')) return act('accept')}));
  }
  box.append(form('Send case message',[note('Message')],d=>act('message',d)));
  if (role !== 'Support' && !reviewing) {
    box.append(form('Ask support to review',[],()=>act('escalate')));
    if (role === 'Buyer' && !c.vendor) box.append(form('Withdraw report',[],()=>{
      if(confirm('Withdraw this report without a refund?')) return act('withdraw');
    }));
  }
  return box;
}

const pickupChecks = new Set();
function caseCard(room, payment, action) {
  const card = element('article');
  card.className = 'order-card';
  const report = payment.report;
  const send = (name, extra = {}) => action({ ...extra, action: name, buyer: payment.buyer });
  card.append(element('h3', payment.name + ' · ' + money(payment.amount)),
    element('p', payment.status + (payment.refund ? ' · ' + money(payment.refund) + ' refunded' : '')));
  if (room.stage !== 'placed') return card;
  if (payment.code) {
    const code = element('p', payment.code);
    code.className = 'pickup-code';
    card.append(element('p', 'Check your items before sharing your pickup code.'), code);
  }
  if (report) {
    for (const c of payment.issues || []) card.append(issuePanel(c,room.me.host?'Host':'Buyer',send));
    if (!room.me.host) card.append(issueForm(room,payment,send));
  }
  if (!report) {
    if (payment.protectUntil && !payment.releasedAt && payment.protectedAmount > 0) {
      const protection = element('section');
      protection.className = 'protection';
      const timer = element('strong');
      timer.dataset.protection = payment.protectUntil;
      const bar = element('progress');
      bar.max = 1800;
      bar.setAttribute('aria-label','Protection time remaining');
      protection.append(element('b','Collected · '+money(payment.protectedAmount)+' protected'),timer,bar);
      if (!room.me.host && payment.protectedAmount) {
        protection.append(element('p','Check your items before releasing payment. Open disputes stay on hold.'),
          form('Release '+money(payment.protectedAmount)+' now',[],()=>{
            if (confirm('End protection now? You cannot file new product claims after release.'))
              return send('release-payment',{amount:payment.protectedAmount});
          }));
      }
      card.append(protection);
    }
    if (payment.ledger?.length) {
      const log = element('details');
      log.append(element('summary','Payment history'));
      for (const row of payment.ledger)
        log.append(element('p',new Date(row.at).toLocaleString('en-IN')+' · '+row.label+' · '+money(row.amount)));
      if (payment.releaseReason) log.append(element('small',payment.releaseReason));
      card.append(log);
    }
    const remaining = payment.remaining;
    const pending = !payment.handoffAt && (!remaining || remaining.length);
    if (payment.issues?.length) card.append(element('h3','Issues · '+payment.issues.length));
    if (payment.disputed) card.append(element('strong',money(payment.disputed)+' under review'));
    if (payment.originalSettlement) card.append(element('p','After-pickup refund adjustments · '+money(payment.adjustmentRefund || 0)));
    if (payment.handoffAt && payment.status === 'Held') card.append(element('p','Collected · simulated host payout '+money(payment.payout || 0)));
    if (payment.supportHold) card.append(element('p','Held for support review.'));
    else if (!pending && !payment.handoffAt && payment.disputed) card.append(element('p','Pickup paused for disputed items.'));
    if (pending && payment.status === 'Held' && room.delivery?.readyAt != null) {
      if (room.me.host) {
        const missing = form('Report uncollected order', [], () => {
          if (confirm('Open a report for ' + payment.name + '? Payment will stay held for resolution.'))
            return send('uncollected');
        });
        missing.classList.add('uncollected');
        missing.hidden = Date.now() < room.delivery.until;
        if (!payment.supportHold) card.append(missing);
      }
      if (payment.response) card.append(element('strong', payment.response));
      if (!room.me.host) {
        for (const response of ['On my way', 'Needs more time']) {
          if (payment.response === response) continue;
          card.append(form(response === 'On my way' ? 'I’m on my way' : 'Request more time', [],
            () => send('pickup-response', { response })));
        }
      }
    }
    if (pending && room.me.host && payment.status === 'Held' && (!room.delivery || room.delivery.readyAt != null)) {
      const checklist = element('fieldset');
      checklist.className = 'pickup-checklist';
      checklist.append(element('legend', 'Items for ' + payment.name));
      const items = room.items.filter(item => item.buyer === payment.buyer && item.status === 'Agreed')
        .map(i=>remaining ? {...i,quantity:remaining.find(l=>l.id===i.id)?.quantity} : i).filter(i=>i.quantity);
      for (const item of items) {
        const row = input('checkedItem', item.quantity + ' × ' + item.name, {
          type: 'checkbox', value: item.id, checked: pickupChecks.has(item.id)
        });
        row.querySelector('input').addEventListener('change', event => {
          if (event.target.checked) pickupChecks.add(item.id);
          else pickupChecks.delete(item.id);
        });
        if (item.link || item.hasImage) {
          const link = element('a', 'View request');
          link.href = '#item-' + item.id;
          link.addEventListener('click', () => document.getElementById('cart-switch').click());
          row.append(link);
        }
        checklist.append(row);
      }
      card.append(form('Confirm pickup', [checklist, input('code', 'Buyer’s pickup code', { inputMode: 'numeric', maxLength: 6 })],
        data => send('handoff', { code: data.code, checkedItems: items.filter(item => pickupChecks.has(item.id)).map(item => item.id) })));
    }
    for (const c of payment.issues || []) card.append(issuePanel(c,room.me.host?'Host':'Buyer',send));
    if (!room.me.host) card.append(issueForm(room,payment,send));
    return card;
  }
  card.append(element('p', 'Report ' + report.status + ' · ' + report.from + ' · ' + report.note));
  if (report.decision) {
    card.append(element('p', report.decision.note));
    return card;
  }
  if (report.status === 'open') card.append(element('p', 'Escalates at ' + new Date(report.deadline).toLocaleString('en-IN')));
  for (const message of report.messages) card.append(element('p', message.from + ' · ' + message.note));
  card.append(form('Send report message', [input('note', 'Report message', { maxLength: 500 })], data => send('case-message', data)));
  if (report.status === 'open') {
    const proposal = report.proposal;
    if (proposal) {
      card.append(element('p', 'Proposed host payout ' + money(proposal.amount) + ' · ' + proposal.note));
      if (proposal.from !== room.me.id) card.append(form('Accept this resolution', [], () => send('agree', proposal)));
    }
    card.append(form('Propose resolution', [amountField(payment), input('note', 'Reason', { maxLength: 500 })],
      data => send('propose', amountAndNote(data))));
  }
  return card;
}
function deliveryPanel(room, action) {
  const panel = element('section');
  panel.className = 'payment-summary';
  const delivery = room.delivery;
  const ready = delivery.readyAt != null;
  panel.classList.add('delivery-panel');
  const dispatched = Boolean(delivery.dispatchedAt);
  const steps = element('ol');
  steps.className = 'delivery-steps';
  const current = ready ? 2 : dispatched ? 1 : 0;
  ['Placed', 'On the way', 'Pickup'].forEach((name, index) => {
    const step = element('li', name);
    if (index === current) step.setAttribute('aria-current', 'step');
    if (index <= current) step.className = 'reached';
    steps.append(step);
  });
  panel.append(steps);
  const time = value => new Date(value).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
  panel.append(element('h3', ready ? 'Pickup at ' + room.pickup :
    delivery.eta ? 'Estimated arrival · ' + time(delivery.eta) : 'Arrival time unknown'));
  if (ready) panel.append(element('p', 'Pickup deadline · ' + time(delivery.until)));
  else if (!room.me.host) panel.append(element('p', 'Wait for the host to confirm arrival before heading to ' + room.pickup + '.'));
  if (room.payments.some(p => p.status === 'Held' && p.report))
    panel.append(element('p', 'Delivery updates continue. Pickup and payment release are paused for reported orders.'));
  if (!room.me.host) return panel;
  function optional(title, content) {
    const details = element('details');
    details.append(element('summary', title), content);
    panel.append(details);
  }
  if (!ready && !dispatched) {
    panel.append(element('p', 'When the courier leaves the store, update everyone here.'),
      form('Mark out for delivery', [], () => action({ action:'dispatch' })));
  }
  const label = element('label', ready ? 'Extend pickup by' : 'Pickup window');
  const select = element('select');
  select.name = 'minutes';
  for (const m of [10,15,30]) select.add(new Option(m + ' minutes', String(m), false, m === 15));
  label.append(select);
  const arrival = form(ready ? 'Extend pickup' : 'Order received · notify buyers', [label], data =>
    action({ action: ready ? 'extend' : 'ready', minutes: Number(data.minutes), until: delivery.until }));
  if (!ready && !dispatched) optional('Already received the order?', arrival);
  else {
    if (!ready) panel.append(element('p', 'Confirm only once you have the order. The pickup window starts immediately.'));
    panel.append(arrival);
  }
  if (!ready) optional(delivery.eta ? 'Change arrival estimate' : 'Add arrival estimate',
    form('Update ETA', [input('minutes', 'Minutes until arrival', {
      type:'number', min:'1', max:'1440', step:'1', required:false, placeholder:'Leave blank if unknown'
    })], data => action({ action:'eta', minutes:Number(data.minutes) })));
  if (!ready && room.payments.every(p => p.status === 'Held' && !p.report && !p.issues?.some(c => c.status !== 'Withdrawn' && c.amount))) {
    const cancel = element('details');
    cancel.append(element('summary','Store cancelled the order?'), form('Confirm cancellation and refund', [], () => {
      if (confirm('Close the room and refund all held test payments?')) return action({action:'store-cancelled'});
    }));
    panel.append(cancel);
  }
  return panel;
}

function updateDelivery(room) {
  const alert = $('delivery-alert');
  const d = room?.delivery;
  if (!alert) return;
  const active = d && !room.closed && room.stage === 'placed' && room.payments.some(p => p.status === 'Held' && !p.handoffAt);
  alert.hidden = !active;
  if (!active) return;
  const now = Date.now();
  const host = room.me.host;
  let text;
  if (d.readyAt != null) {
    if (host) for (const form of document.querySelectorAll('.uncollected')) form.hidden = now < d.until;
    if (!room.payments.some(p => p.status === 'Held' && !p.report && !p.handoffAt && (!p.remaining || p.remaining.length))) {
      text = 'Order received · pickup paused during review';
    } else text = now < d.until ? 'Ready for pickup · ' + room.pickup :
      host ? 'Pickup window ended. Extend it or report any uncollected items.' : 'Pickup window ended. Request more time in Cart.';
  } else if (d.eta && now >= d.eta) {
    text = host ? 'ETA reached. Update the estimate or confirm arrival.' : 'ETA passed · awaiting host update';
  } else if (host && !d.eta && now - (d.updatedAt || room.proof.placedAt) >= 10 * 60000) {
    text = 'Reminder · update delivery or confirm arrival in Cart.';
  } else text = d.dispatchedAt ? 'Out for delivery' : 'Waiting for delivery';
  if (alert.textContent !== text) alert.textContent = text;
  const end = d.until || d.eta;
  const seconds = Math.ceil((end - now) / 1000);
  $('clock').textContent = seconds > 0 ? (d.readyAt != null ? 'Pickup time left' : 'Estimated arrival in') +
    ' · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') : '';
}

function protectionTimers(room) {
  const now = Date.now() + (room?.clockOffset || 0);
  for (const timer of document.querySelectorAll('[data-protection]')) {
    const s = Math.min(1800,Math.max(0,Math.ceil((Number(timer.dataset.protection)-now)/1000)));
    timer.textContent = s ? Math.floor(s/60)+':'+String(s%60).padStart(2,'0') : 'Checking settlement…';
    timer.nextElementSibling.value = s;
    if (!s) timer.parentElement.querySelector('button')?.setAttribute('disabled','');
  }
}
export function updateClock(room) {
  protectionTimers(room);
  const deadline = room?.stage === 'locked' ? room.deadline : room?.stage === 'open' ? room.placementDeadline : null;
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null;
  const label = room?.stage === 'locked' ? 'Time to post proof' : 'Time to place and confirm order';
  $('clock').textContent = seconds === null ? '' : label + ' · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  updateDelivery(room);
}
let shown = '';
let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => {
      checkoutScript = undefined;
      script.remove();
      reject(new Error('Razorpay Checkout could not load. Try again.'));
    };
    document.head.append(script);
  });
  return checkoutScript;
}
async function gatewayCheckout(action, amount) {
  await loadCheckout();
  const { checkout } = await action({ action: 'gateway-start', amount });
  const callback = await new Promise(resolve => {
    const modal = new window.Razorpay({
      ...checkout, name: 'CartUp', description: 'Group order · Test Mode',
      handler: resolve, modal: { ondismiss: () => resolve(null) }
    });
    modal.open();
  });
  if (callback) await action({ action: 'gateway-check', callback });
}
function paymentControl(room, amount, action) {
  const pay = () => room.gatewayTest ? gatewayCheckout(action, amount) : action({ action: 'pay', amount });
  const label = room.gatewayTest ? 'Open Razorpay Test Checkout' : 'Pay ' + money(amount) + ' in test mode';
  return slideControl(label,(room.gatewayTest ? 'Slide to checkout' : 'Slide to pay') + ' · ' + money(amount),pay);
}
function slideControl(label, captionText, pay) {
  const node = form(label, [], pay);

  const handle = node.querySelector('button');
  handle.type = 'button';
  handle.textContent = '»';
  handle.setAttribute('aria-label', label + ' · confirm without sliding');
  const track = element('div');
  track.className = 'pay-track';
  const caption = element('span',captionText);
  node.prepend(track);
  track.append(handle, caption);
  let drag;
  function reset() {
    drag = null;
    track.classList.remove('dragging');
    handle.style.removeProperty('transform');
  }
  handle.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const distance = track.clientWidth - handle.offsetWidth - 8;
    if (distance <= 0) return;
    handle.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, distance };
    track.classList.add('dragging');
  };
  handle.onpointermove = event => {
    if (event.pointerId !== drag?.id) return;
    const x = Math.min(drag.distance, Math.max(0, event.clientX - drag.x));
    handle.style.transform = 'translateX(' + x + 'px)';
  };
  handle.onpointerup = event => {
    if (event.pointerId !== drag?.id) return;
    const complete = event.clientX - drag.x >= drag.distance * .95;
    reset();
    if (complete && node.isConnected && !handle.disabled) node.requestSubmit();
  };
  handle.onlostpointercapture = handle.onpointercancel = reset;
  // Keyboard and assistive clicks have no pointer travel. Offer a separate tap action too.
  function confirmPayment() {
    if (!handle.disabled && confirm(label + '?')) node.requestSubmit();
  }
  handle.onclick = event => { if (event.detail === 0) confirmPayment(); };
  const alternative = element('button', 'Confirm without sliding');
  alternative.type = 'button';
  alternative.className = 'pay-alternative';
  alternative.onclick = confirmPayment;
  track.after(alternative);
  return node;
}

export function renderCheckout(room, action) {
  const signature = JSON.stringify([room.stage, room.delivery, room.closed, room.payments, room.items, room.proof?.shareUrl || room.proof?.reference, room.hostRating, room.gatewayTest, room.checkoutPending]);
  if (signature === shown) return;
  shown = signature;
  $('order-flow').hidden = false;
  $('order-status').textContent = orderProgress(room) + (room.hostFlag ? ' · ' + room.hostFlag : '');
  updateClock(room);
  const controls = $('order-controls');
  controls.replaceChildren();
  if (room.stage === 'open' && room.me.host) {
    const lock = form('Lock · up to 2 minutes for proof', [], () => action({ action: 'lock' }));
    lock.querySelector('button').disabled = !readiness(room).ready;
    controls.append(lock);
  } else if (room.stage === 'open' && !room.payments.length && room.items.length && room.items.every(item => item.status === 'Agreed')) {
    const amount = room.items.reduce((sum, item) => sum + item.paise, 0);
    if (amount > 0) {
      const summary = element('section');
      summary.className = 'payment-summary';
      const items = element('ul');
      for (const item of room.items) {
        items.append(element('li', item.quantity + ' × ' + item.name + ' · ' + money(item.paise)));
      }
      summary.append(element('h3', 'Review your payment'), items, element('strong', 'Total · ' + money(amount)),
        element('p', room.gatewayTest ? 'Razorpay Test Mode · Host settlements and refunds are simulated locally.' :
          'Test checkout · The host’s payout is simulated after pickup confirmation.'),
        paymentControl(room, amount, action));
      if (room.gatewayTest && room.checkoutPending) {
        summary.append(form('Check Razorpay payment status', [], () => action({ action: 'gateway-check' })));
      }
      controls.append(summary);
    }
  } else if (room.stage === 'locked' && room.me.host) {
    if (room.store === 'Instamart') {
      controls.append(form('Post Instamart order link', [
        element('p', 'In Swiggy Instamart, open the order, tap Share and copy the link. Paste it here so buyers can open the shared order.'),
        input('shareUrl', 'Shared Instamart order link', { type: 'url', maxLength: 2048, placeholder: 'https://…' })],
      data => action({ action: 'proof', shareUrl: data.shareUrl })));
    } else {
      controls.append(form('Post receipt screenshot', [
        element('p', 'Copy the order ID from the store’s Order placed screen. Upload that screen with the ID visible and personal details cropped out.'),
        input('reference', 'Merchant order ID', { minLength: 3, maxLength: 64, placeholder: 'e.g. DEMO-101', autocomplete: 'off' }),
        input('image', 'Order placed screenshot · PNG, JPEG or WebP, up to 1 MB', { type: 'file', accept: 'image/png,image/jpeg,image/webp' })],
      async data => action({ action: 'proof', reference: data.reference, image: await proofData(data.image) })));
    }
  } else if (room.stage === 'expired') {
    const reason = room.closeReason === 'store-cancelled' ? 'The store cancelled this order.' : room.closeReason === 'pickup-timeout' ? 'The pickup window ended before proof was posted.' :
      room.closeReason === 'placement-timeout' ? 'The order window ended before proof was posted.' :
      'The host missed the proof deadline.';
    controls.append(element('p', reason + ' The room closed and any held test payments were marked refunded.'));
    if (!room.me.host && room.closeReason !== 'store-cancelled' && room.deadline && room.payments.length) {
      controls.append(room.hostRating ? element('p', 'Your host rating · ' + room.hostRating + '/5') :
        form('Rate host', [input('rating', 'Rating from 1 to 5', { type: 'number', min: '1', max: '5', step: '1' })],
          data => action({ action: 'rate-host', rating: Number(data.rating) })));
    }
  }
  if (room.delivery && room.stage === 'placed' && !room.closed && room.payments.some(p => p.status === 'Held' && !p.handoffAt))
    controls.append(deliveryPanel(room, action));
  if (room.me.host && room.stage === 'placed') {
    const panel = element('section');
    panel.className = 'balance-sheet';
    panel.append(element('h3','Payment summary'));
    const sum = key => room.payments.reduce((n,p)=>n+(p[key] || 0),0);
    const pending = sum('amount')-sum('payout')-sum('refund')-sum('protectedAmount')-sum('disputed');
    for (const [label,value] of [['Order total',sum('amount')],['Released',sum('payout')],['Protected',sum('protectedAmount')],['Disputed',sum('disputed')],['Refunded',sum('refund')],['Awaiting pickup',pending]]) {
      const row = element('div',label);
      row.append(element('b',money(value)));
      panel.append(row);
    }
    controls.append(panel);
  }
  if (room.proof) controls.append(image(room.proof));
  for (const payment of room.payments) controls.append(caseCard(room, payment, action));
  protectionTimers(room);
}
const roomStages = { open: 'Cart open', locked: 'Awaiting merchant confirmation', placed: 'Order placed', expired: 'Room closed' };
let inspectedRoom;
let inspectedVersion;
let inspectionRevision = 0;
async function inspectRoom(api, id, live = false) {
  if (inspectedRoom !== id) inspectedVersion = undefined;
  inspectedRoom = id;
  const revision = ++inspectionRevision;
  const panel = $('admin-room-detail');
  panel.hidden = false;
  if (!live) panel.replaceChildren(element('p', 'Loading room…'));
  try {
    const params = new URLSearchParams({ room: id });
    if (live && inspectedVersion) params.set('version', inspectedVersion);
    const { room, version } = await api('/api/support?' + params);
    if (revision !== inspectionRevision) return;
    if (!room) return;
    inspectedVersion = version;
    const offsets = Array.from(panel.querySelectorAll('.support-scroll'), node => node.scrollTop);
    const contents = [
      element('h2', room.store + ' · ' + room.host),
      element('p', roomStages[room.stage] + ' · ' + (room.listed ? 'Listed nearby' : 'Invite-only')),
      element('p', 'Pickup · ' + room.pickup + ' · ' + room.time + ' · ' + room.area),
      element('p', 'Members · ' + room.members.map(member => member.name).join(', '))
    ];
    if (room.stage === 'locked' && room.deadline) contents.push(element('p', 'Proof deadline · ' + new Date(room.deadline).toLocaleString()));
    if (room.hostFlag) contents.push(element('p', room.hostFlag));
    if (room.proof) contents.push(image(room.proof));
    const chat = element('div');
    chat.className = 'support-scroll';
    chat.setAttribute('tabindex', '0');
    for (const message of room.messages) chat.append(element('p', message.name + ' · ' + message.text));
    if (!room.messages.length) chat.append(element('p', 'No messages yet.'));
    const cart = element('div');
    cart.className = 'support-scroll';
    cart.setAttribute('tabindex', '0');
    const agreed = room.items.filter(item => item.status === 'Agreed').reduce((sum, item) => sum + item.paise, 0);
    for (const item of room.items) {
      const row = element('article');
      row.className = 'order-card';
      row.append(element('p', item.buyerName + ' · ' + item.quantity + ' × ' + item.name + ' · ' + item.status +
        (item.paise === undefined ? '' : ' · ' + money(item.paise))));
      if (item.link) {
        const link = element('a', 'Product link');
        link.href = item.link;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        row.append(link);
      }
      if (item.image) {
        const show = element('details');
        const photo = document.createElement('img');
        photo.className = 'proof';
        photo.alt = item.name + ' screenshot';
        photo.loading = 'lazy';
        photo.src = item.image;
        show.append(element('summary', 'View screenshot'), photo);
        row.append(show);
      }
      cart.append(row);
    }
    if (!room.items.length) cart.append(element('p', 'No items requested.'));
    contents.push(element('h3', 'Room chat'), chat, element('h3', 'Cart · ' + money(agreed) + ' agreed'), cart,
      element('h3', 'Payments and reports'));
    if (!room.payments.length) contents.push(element('p', 'No payments recorded.'));
    for (const payment of room.payments) {
      contents.push(element('p', payment.name + ' · ' + money(payment.amount) + ' · ' + payment.status +
        (payment.refund ? ' · ' + money(payment.refund) + ' refunded' : '')));
      if (!payment.report) continue;
      contents.push(element('p', 'Report ' + payment.report.status + ' · ' + payment.report.note));
      for (const message of payment.report.messages) contents.push(element('p', message.from + ' · ' + message.note));
    }
    panel.replaceChildren(...contents);
    chat.scrollTop = offsets[0] || 0;
    cart.scrollTop = offsets[1] || 0;
  } catch (error) {
    if (live && revision === inspectionRevision) throw error;
    if (revision === inspectionRevision) panel.replaceChildren(element('p', error.message));
  }
}
let activeSignature, issueSignature;
export async function loadSupport(api, { live = false } = {}) {
  const { cases, active, issues = [] } = await api(live ? '/api/support?activity=1' : '/api/support');
  const signature = JSON.stringify(issues);
  if (signature !== issueSignature && !$('support-issues').contains(document.activeElement)) {
    issueSignature = signature;
    const cards = issues.sort((a,b)=>Number(b.issue.status==='Support review')-Number(a.issue.status==='Support review')).map(entry=>{
      const panel = issuePanel(entry.issue,'Support',async (action,data)=>{
        const result = await api('/api/support',{...data,action,room:entry.room,buyer:entry.buyer});
        if (action !== 'issue-image') { document.activeElement.blur(); await loadSupport(api); }
        return result;
      });
      panel.prepend(element('strong',entry.store+' · '+entry.name+' / '+entry.host));
      const inspect = element('button','View order');
      inspect.onclick = async()=>{ await inspectRoom(api,entry.room); $('admin-room-detail').scrollIntoView(); };
      panel.append(inspect);
      return panel;
    });
    $('support-issues').replaceChildren(...(cards.length ? cards : [element('p','No item reports.')]));
  }
  const rooms = $('admin-rooms');
  const nextActive = JSON.stringify(active);
  if (nextActive !== activeSignature) {
  activeSignature = nextActive;
  rooms.replaceChildren();
  if (!active.length) rooms.append(element('p', 'No active rooms.'));
  for (const room of active) {
    const row = element('article');
    row.className = 'entry';
    const open = element('button', 'View room');
    open.setAttribute('aria-label', 'View ' + room.store + ' room hosted by ' + room.host);
    open.addEventListener('click', () => inspectRoom(api, room.id));
    row.append(element('h3', room.store + ' · ' + room.host), element('p', roomStages[room.stage] + ' · ' + room.area),
      element('p', room.people + ' people · ' + room.entries + ' cart entries · ' + room.messages + ' messages'), open);
    rooms.append(row);
  }
  }
  if (live) {
    if (inspectedRoom) await inspectRoom(api, inspectedRoom, true);
    return;
  }
  const list = $('cases');
  list.replaceChildren();
  if (!cases.length) list.append(element('p', 'No escalated reports.'));
  for (const entry of cases) {
    const panel = element('article');
    panel.className = 'panel';
    panel.append(element('h2', entry.name + ' · ' + entry.store),
      element('p', entry.host + ' · ' + entry.pickup + ' · ' + entry.time),
      element('p', entry.report.from + ' reported · ' + entry.report.note),
      element('p', money(entry.amount) + ' · ' + entry.status));
    if (entry.proof) panel.append(image(entry.proof));
    for (const item of entry.items) panel.append(element('p', item.quantity + ' × ' + item.name + ' · ' + money(item.paise)));
    const details = element('details');
    details.append(element('summary', 'Order and report messages'));
    for (const message of entry.messages) details.append(element('p', message.name + ' · ' + message.text));
    for (const message of entry.report.messages) details.append(element('p', message.from + ' · ' + message.note));
    const amount = amountField(entry);
    const amountInput = amount.querySelector('input');
    amountInput.value = '0.00';
    const refund = element('p');
    refund.className = 'refund-preview';
    refund.setAttribute('aria-live', 'polite');
    function previewRefund() {
      refund.textContent = amountInput.value !== '' && amountInput.validity.valid
        ? 'Buyer receives a simulated refund of ' + money(entry.amount - Math.round(Number(amountInput.value) * 100))
        : 'Enter a valid host amount to preview the buyer refund.';
    }
    amountInput.addEventListener('input', previewRefund);
    previewRefund();
    panel.append(details, form('Record decision', [amount, refund, input('note', 'Reason', { maxLength: 500 })], async data => {
      await api('/api/support', { room: entry.room, buyer: entry.buyer, ...amountAndNote(data) });
      await loadSupport(api);
    }));
    list.append(panel);
  }
  if (inspectedRoom) await inspectRoom(api, inspectedRoom, true);
}
