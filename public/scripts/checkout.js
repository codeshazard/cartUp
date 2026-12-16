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
  if (!report) {
    if (payment.status === 'Held' && room.delivery?.readyAt != null) {
      if (room.me.host) {
        const missing = form('Report uncollected order', [], () => {
          if (confirm('Open a report for ' + payment.name + '? Payment will stay held for resolution.'))
            return send('uncollected');
        });
        missing.classList.add('uncollected');
        missing.hidden = Date.now() < room.delivery.until;
        card.append(missing);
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
    if (room.me.host && payment.status === 'Held' && (!room.delivery || room.delivery.readyAt != null)) {
      const checklist = element('fieldset');
      checklist.className = 'pickup-checklist';
      checklist.append(element('legend', 'Items for ' + payment.name));
      const items = room.items.filter(item => item.buyer === payment.buyer && item.status === 'Agreed');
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
    const details = element('details');
    details.append(element('summary', 'Report a problem'), form('File report', [
      input('note', 'What happened?', { maxLength: 500 }),
      input('safety', 'Safety concern · send directly to support', { type: 'checkbox', required: false })
    ], data => send('report', { note: data.note, safety: data.safety === 'on' })));
    card.append(details);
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
  panel.append(element('h3', ready ? 'Pickup at ' + room.pickup : 'Delivery updates'));
  if (!ready) {
    panel.append(element('p', delivery.eta ? 'Estimated arrival · ' + new Date(delivery.eta).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}) :
      'No estimate yet. Pickup starts when the host confirms arrival.'));
  }
  if (room.payments.some(p => p.status === 'Held' && p.report))
    panel.append(element('p', 'Delivery updates continue. Pickup and payment release are paused for reported orders.'));
  if (!room.me.host) return panel;
  if (!ready) {
    panel.append(form('Update ETA', [
      input('minutes', 'Minutes until arrival', { type: 'number', min: '1', max: '1440', step: '1', required: false, placeholder: 'Leave blank if unknown' })
    ], data => action({ action: 'eta', minutes: Number(data.minutes) })));
    if (!delivery.dispatchedAt) panel.append(form('Mark out for delivery', [], () => action({ action:'dispatch' })));
  }
  const label = element('label', ready ? 'Extend pickup by' : 'Pickup duration after arrival');
  const select = element('select');
  select.name = 'minutes';
  for (const m of [10,15,30]) select.add(new Option(m + ' minutes', String(m), false, m === 15));
  label.append(select);
  panel.append(form(ready ? 'Extend pickup' : 'Order received · notify buyers', [label], data =>
    action({ action: ready ? 'extend' : 'ready', minutes: Number(data.minutes), until: delivery.until })));
  if (!ready && room.payments.every(p => p.status === 'Held' && !p.report)) {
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
  const active = d && !room.closed && room.stage === 'placed' && room.payments.some(p => p.status === 'Held');
  alert.hidden = !active;
  if (!active) return;
  const now = Date.now();
  const host = room.me.host;
  let text;
  if (d.readyAt != null) {
    if (host) for (const form of document.querySelectorAll('.uncollected')) form.hidden = now < d.until;
    if (!room.payments.some(p => p.status === 'Held' && !p.report)) {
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

export function updateClock(room) {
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
  const node = form(label, [], pay);

  const handle = node.querySelector('button');
  handle.type = 'button';
  handle.textContent = '»';
  handle.setAttribute('aria-label', label + ' · confirm without sliding');
  const track = element('div');
  track.className = 'pay-track';
  const caption = element('span', (room.gatewayTest ? 'Slide to checkout' : 'Slide to pay') + ' · ' + money(amount));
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
  if (room.delivery && room.stage === 'placed' && !room.closed && room.payments.some(p => p.status === 'Held'))
    controls.append(deliveryPanel(room, action));
  if (room.proof) controls.append(image(room.proof));
  for (const payment of room.payments) controls.append(caseCard(room, payment, action));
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
let activeSignature;
export async function loadSupport(api, { live = false } = {}) {
  const { cases, active } = await api(live ? '/api/support?activity=1' : '/api/support');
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
