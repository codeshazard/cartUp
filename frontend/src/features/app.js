import { subscribeLive } from './live.js';
import { setMessages } from './messages.jsx';
import { renderCheckout, updateClock, loadSupport, proofData } from './checkout.js';
import { shoppingGroups } from './progress.js';
const $ = id => document.getElementById(id);
const dataOf = form => Object.fromEntries(new FormData(form));
let roomId = new URLSearchParams(location.search).get('room');
let roomPath = '/api/rooms/' + encodeURIComponent(roomId);
const tokenKey = id => 'commoncart-room-' + id;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
let area = '';
let point = null;
let mode;
let room;
let renderedMessages = '';
let discoveryLive;
let readMessages;
function updateActivity() {
  if (!room?.me) return;
  const count = room.messages.length;
  if (readMessages === undefined || (!document.hidden && !$('room-body').classList.contains('show-cart')))
    readMessages = count;
  const pending = room.stage === 'open' ? room.items.filter(item =>
    room.me.host ? ['Requested', 'Offered'].includes(item.status) : item.status === 'Quoted').length : 0;
  for (const [id, title, number] of [['chat-switch', 'Chat', count - readMessages], ['cart-switch', 'Cart', pending]]) {
    const label = number ? title + ' (' + number + ')' : title;
    if ($(id).textContent !== label) $(id).textContent = label;
  }
}
document.addEventListener('visibilitychange', updateActivity);
let shownItems = '';
let nearbyRevision = 0;
let nearbySnapshot;
let roomRevision = 0;
let roomVersion;
let mapZoom = 15;
let mapPins = [];
let mapCenter;

function worldPixel(position, zoom) {
  const size = 256 * 2 ** zoom;
  const latitude = Math.max(-85.0511, Math.min(85.0511, position.lat)) * Math.PI / 180;
  return { x: (position.lon + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * size };
}
function drawMap() {
  const map = $('map');
  const width = map.clientWidth;
  const height = map.clientHeight;
  map.replaceChildren();
  $('map-controls').hidden = !mapCenter;
  if (!mapCenter || !width || !height) return;
  const center = worldPixel(mapCenter, mapZoom);
  const left = center.x - width / 2;
  const top = center.y - height / 2;
  const count = 2 ** mapZoom;
  function place(node, x, y) {
    node.style.left = x + 'px';
    node.style.top = y + 'px';
    map.append(node);
  }
  for (let y = Math.max(0, Math.floor(top / 256)); y < Math.min(count, Math.ceil((top + height) / 256)); y++) {
    for (let x = Math.floor(left / 256); x < Math.ceil((left + width) / 256); x++) {
      const tile = el('img', '', 'map-tile');
      tile.alt = '';
      tile.referrerPolicy = 'origin';
      tile.src = 'https://tile.openstreetmap.org/' + mapZoom + '/' + ((x % count + count) % count) + '/' + y + '.png';
      place(tile, x * 256 - left, y * 256 - top);
    }
  }
  place(el('span', 'Your area', 'map-you'), width / 2, height / 2);
  for (const { point, button } of mapPins) {
    const pixel = worldPixel(point, mapZoom);
    const x = ((pixel.x - center.x + count * 384) % (count * 256)) - count * 128 + width / 2;
    const y = pixel.y - top;
    if (x < 22 || x > width - 22 || y < 22 || y > height - 22) continue;
    place(button, x, Math.abs(x - width / 2) < 2 && Math.abs(y - height / 2) < 2 ? y - 37 : y);
  }
  $('zoom-out').disabled = mapZoom <= 12;
  $('zoom-in').disabled = mapZoom >= 17;
}
for (const [id, delta] of [['zoom-out', -1], ['zoom-in', 1]]) {
  $(id).addEventListener('click', () => { mapZoom += delta; drawMap(); });
}
new ResizeObserver(drawMap).observe($('map'));

function el(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
async function api(path, data, token, signal) {
  const headers = {};
  const session = sessionStorage.getItem('commoncart-session');
  if (session) headers['X-CommonCart-Session'] = session;
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(path, { method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined,
    signal: signal ?? (data ? undefined : AbortSignal.timeout(15000)) });
  const result = await response.json();
  const serverTime = Number(response.headers.get('X-Server-Time')) || Date.parse(response.headers.get('date'));
  if (result.room && Number.isFinite(serverTime)) result.room.clockOffset = serverTime - Date.now();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
function feedback(message = '') { $('notice').textContent = message; }
function onSubmit(form, handler, notice = $('notice')) {
  let pending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    const button = event.submitter;
    if (button) button.disabled = true;
    notice.textContent = '';
    try { await handler(dataOf(form), form); }
    catch (error) { notice.textContent = error.message; }
    finally { pending = false; if (button) button.disabled = false; }
  });
}
let ordersSnapshot;
async function loadOrders() {
  const { orders } = await api('/api/my-orders');
  $('orders-error').textContent = orders.length ? '' : 'Orders you host or join will appear here.';
  if (roomId) return;
  const snapshot = JSON.stringify(orders);
  if (ordersSnapshot === snapshot) return;
  ordersSnapshot = snapshot;
  const active = $('active-orders'), history = $('history-list');
  active.replaceChildren();
  history.replaceChildren();
  for (const order of orders) {
    const card = el('a', '', 'order-link');
    card.href = location.pathname + '?room=' + encodeURIComponent(order.id);
    const status = order.reported ? 'Report in progress' : order.stage === 'expired' ? 'Closed' :
      order.closed ? 'Completed' : order.stage === 'locked' ? 'Locked' : order.stage === 'placed' ? 'Placed' : 'Open';
    card.append(el('strong', order.store + ' · ' + status + ' →'),
      el('small', (order.hosting ? 'Hosting' : 'Joined') + ' · ' + order.pickup + ' · ' +
        new Date(order.created).toLocaleString('en-IN', { day:'numeric', month:'short', hour:'numeric', minute:'2-digit' })));
    (order.closed && !order.reported ? history : active).append(card);
  }
  $('past-orders').hidden = !history.childElementCount;
}
async function nearby() {
  const revision = ++nearbyRevision;
  const params = new URLSearchParams({ area });
  if (point) { params.set('lat', point.lat); params.set('lon', point.lon); }
  const entries = await api('/api/nearby?' + params, undefined, undefined, AbortSignal.timeout(10000));
  if (revision !== nearbyRevision) return;
  updateNearbyStatus('Updates automatically');
  const snapshot = JSON.stringify([String(params), entries]);
  if (snapshot === nearbySnapshot) return;
  nearbySnapshot = snapshot;
  $('area-name').textContent = area;
  $('nearby').hidden = false;
  const list = $('list');
  list.replaceChildren();
  mapCenter = point;
  mapPins = [];
  const pins = new Map();
  for (const [kind, records] of [['order', entries.rooms], ['request', entries.requests]]) {
    for (const entry of records) {
      const isOrder = kind === 'order';
      const title = isOrder ? entry.host + ' is ordering from ' + entry.store : 'Looking for an ' + entry.store + ' host';
      const card = el('article', '', 'entry');
      card.append(el('h4', title), el('p', isOrder ? entry.pickup + ' · ' + entry.time : entry.area));
      if (isOrder) {
        const link = el('a', 'Open order room');
        link.href = location.pathname + '?room=' + entry.id;
        card.append(link);
      } else if (entry.mine) {
        const withdraw = el('button', 'Withdraw request', 'secondary');
        withdraw.addEventListener('click', async () => {
          withdraw.disabled = true;
          try { await api('/api/requests/withdraw', { id: entry.id }); await nearby(); }
          catch (error) { feedback(error.message); withdraw.disabled = false; }
        });
        card.append(withdraw);
      }
      list.append(card);
      document.dispatchEvent(new CustomEvent('listing', { detail: { card, entry, isOrder } }));
      if (!point || !entry.point) continue;
      const key = entry.point.lat + ',' + entry.point.lon;
      const group = pins.get(key) || { point: entry.point, entries: [] };
      group.entries.push({ isOrder, card });
      pins.set(key, group);
    }
  }
  for (const { point, entries: group } of pins.values()) {
    const orders = group.filter(entry => entry.isOrder).length;
    const label = orders === 1 && group.length === 1 ? 'Order' : orders ? group.length + ' nearby' : group.length === 1 ? 'Request' : group.length + ' requests';
    const pin = el('button', label, 'map-pin' + (orders ? '' : ' red'));
    pin.addEventListener('click', () => {
      for (const entry of list.children) entry.classList.toggle('highlight', group.some(marker => marker.card === entry));
      group[0].card.scrollIntoView({ block: 'nearest' });
    });
    mapPins.push({ point, button: pin });
  }
  drawMap();
  if (!list.children.length) list.append(el('p', 'No orders or requests in this area yet.'));
  $('map-note').textContent = !point ? 'Use device location to show approximate pins. Area results are listed alongside the map.'
    : pins.size ? 'Pins show approximate areas. Zoom out or use the list to see more orders.' : 'No nearby orders with a map position yet.';
}
function updateNearbyStatus(message) {
  const status = $('nearby-live');
  if (status.textContent !== message) status.textContent = message;
}
function showEditor(nextMode) {
  mode = nextMode;
  $('listing-form').reset();
  $('editor-notice').textContent = '';
  $('host-fields').hidden = mode !== 'host';
  for (const name of ['pickup']) $('listing-form').elements[name].required = mode === 'host';
  $('editor-title').textContent = mode === 'host' ? 'Start an order' : 'Ask for a host';
  $('publish').textContent = mode === 'host' ? 'Create room' : 'Post request';
  $('editor').showModal();
}
// Keep two quick submissions from applying room snapshots out of order.
let lastAction = Promise.resolve();
function action(data) {
  const result = lastAction.then(() => submitAction(data));
  lastAction = result.catch(() => {});
  return result;
}
async function submitAction(data) {
  ++roomRevision;
  const result = await api(roomPath, data, localStorage.getItem(tokenKey(roomId)));
  ++roomRevision;
  if (result.token) localStorage.setItem(tokenKey(roomId), result.token);
  roomVersion = undefined;
  if (result.room) showRoom(result.room);
  return result;
}
const itemPhotos = new Map();
const thumbnailLoader = typeof IntersectionObserver === 'undefined' ? null :
  new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      thumbnailLoader.unobserve(entry.target);
      entry.target.dispatchEvent(new Event('preview'));
    }
  }, { rootMargin: '120px' });
function requestControls(item) {
  const controls = el('div', '');
  const actions = el('div', '', 'row');
  const edit = el('button', 'Edit');
  const remove = el('form', '');
  remove.append(el('button', 'Remove'));
  onSubmit(remove, () => {
    if (confirm('Remove ' + item.name + ' from your cart?')) return action({ action: 'remove-item', item: item.id });
  });
  actions.append(edit, remove);
  if (item.status === 'Quoted') {
    const decline = el('form', '');
    decline.append(el('button', 'Decline and request a new quote'));
    onSubmit(decline, () => action({ action: 'decline', item: item.id, quote: item.quote }));
    actions.append(decline);
  }
  controls.append(actions);
  if (item.status === 'Quoted') {
    const details = el('details', '');
    const form = el('form', '', 'stack');
    const label = el('label', 'Your total for all ' + item.quantity + ' (₹)');
    const amount = document.createElement('input');
    Object.assign(amount, { type: 'number', name: 'amount', required: true, step: '0.01', inputMode: 'decimal' });
    label.append(amount);
    const option = el('label', '');
    const custom = document.createElement('input');
    custom.type = 'checkbox';
    option.append(custom, ' Custom total discussed in chat');
    const help = el('small', '');
    function limits() {
      amount.min = custom.checked ? '0.01' : ((Math.max(1, item.paise - 1000)) / 100).toFixed(2);
      amount.max = custom.checked ? '99999.99' : ((item.paise - 1) / 100).toFixed(2);
      help.textContent = custom.checked ? 'The host must confirm this custom amount.' :
        'Offer ₹' + amount.min + ' to ₹' + amount.max + ' · up to ₹10 less. Host approval required.';
    }
    custom.checked = custom.disabled = item.paise === 1;
    custom.onchange = limits;
    limits();
    form.append(label, help, option, el('button', 'Send offer'));
    onSubmit(form, data => action({ action: 'offer', item: item.id, quote: item.quote, amount: data.amount, custom: custom.checked }));
    details.append(el('summary', 'Suggest another price'), form);
    controls.append(details);
  }
  edit.addEventListener('click', () => {
    const form = $('item-form').cloneNode(true);
    form.removeAttribute('id');
    form.hidden = false;
    form.reset();
    for (const field of ['name', 'quantity', 'link']) form.elements.namedItem(field).value = item[field];
    form.querySelector('button').textContent = 'Save and request a new quote';
    if (item.hasImage) {
      const label = el('label', 'Remove existing screenshot ');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'removePhoto';
      label.append(checkbox);
      form.querySelector('button').before(label);
    }
    const cancel = el('button', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => { form.remove(); actions.hidden = false; edit.focus(); });
    form.append(cancel);
    onSubmit(form, async ({ photo, removePhoto, ...data }) => {
      if (photo?.size) data.image = await proofData(photo);
      else if (removePhoto) data.image = '';
      await action({ ...data, action: 'edit-item', item: item.id });
    });
    actions.hidden = true;
    controls.append(form);
    form.elements.namedItem('name').focus();
  });
  return controls;
}
const price = value => currency.format(value / 100);
function billLine(label, value, strong = false) {
  const row = el('div', '', strong ? 'bill-line grand' : 'bill-line');
  row.append(el('span', label), el('strong', value));
  return row;
}
function renderShoppingSummary(room) {
  const summary = $('shopping-summary');
  const groups = shoppingGroups(room);
  summary.hidden = !groups.size;
  if (summary.hidden) return;
  const list = el('ul', '', 'receipt');
  let amount = 0, units = 0;
  for (const { item, quantity, paise } of groups.values()) {
    amount += paise;
    units += quantity;
    const line = el('li', '', 'bill-line');
    const label = el('span', quantity + ' × ');
    const product = el(room.me.host ? 'a' : 'strong', item.name);
    if (room.me.host) product.href = item.link || '#item-' + item.id;
    if (item.link) {
      product.target = '_blank';
      product.rel = 'noopener noreferrer';
    }
    label.append(product);
    if (item.hasImage) {
      const preview = el('a', ' Screenshot');
      preview.href = '#item-' + item.id;
      preview.addEventListener('click', () => {
        const details = document.getElementById('item-' + item.id)?.querySelector('details');
        if (details) details.open = true;
      });
      if (item.link) label.append(preview);
    }
    line.append(label, el('strong', price(paise)));
    list.append(line);
  }
  const pending = room.groupCart?.pending ?? room.items.filter(item => item.status !== 'Agreed').length;
  summary.replaceChildren(el('h3', (room.me.host ? '' : 'Group cart · ') + (pending ? 'Agreed items' : 'Final cart')),
    el('p', room.store + ' · ' + units + (units === 1 ? ' unit' : ' units') +
      (pending ? ' · ' + pending + ' pending, excluded' : ' · All prices agreed')),
    list, billLine('Order total', price(amount), true));
}
function showRoom(next) {
  room = next;
  $('room-type').textContent = (room.listed ? 'Nearby order' : 'Invite-only room') + ' · ' + room.area;
  $('room-title').textContent = room.store + ' with ' + room.host;
  $('room-pickup').textContent = room.pickup + ' · ' + room.time;
  $('invite').value = location.href;
  $('share-note').hidden = !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  $('join').hidden = Boolean(room.me) || !room.canJoin;
  $('room-body').hidden = !room.me;
  $('share').hidden = !room.me || !room.canJoin;
  if (!room.me) return;
  $('message-form').hidden = room.closed;
  renderCheckout(room, action);
  document.dispatchEvent(new CustomEvent('roomview', { detail: room }));
  $('members').textContent = room.people.map(person => person.name).join(', ');
  updateActivity();
  const messages = JSON.stringify(room.messages);
  if (messages !== renderedMessages) {
    renderedMessages = messages;
    setMessages(room.messages);
  }
  const items = JSON.stringify([room.items, room.groupCart, room.stage, room.checkoutPending, room.payments.map(({ buyer, status, refund }) => [buyer, status, refund])]);
  if (items === shownItems) return;
  shownItems = items;
  renderShoppingSummary(room);
  $('item-form').hidden = room.me.host || room.stage !== 'open' || room.checkoutPending || room.payments.length > 0;
  const totals = new Map();
  let agreed = 0, pending = 0, unpriced = 0;
  for (const item of room.items) {
    const total = totals.get(item.buyer) || { name: item.buyerName, agreed: 0, pending: 0 };
    if (item.status === 'Agreed') { agreed += item.paise; total.agreed += item.paise; }
    else if (['Quoted', 'Offered'].includes(item.status)) { pending += item.paise; total.pending += item.paise; }
    else unpriced++;
    totals.set(item.buyer, total);
  }
  const add = $('add-request');
  if (add) {
    add.hidden = $('item-form').hidden;
    if (!room.items.length) add.open = true;
    else if (!add.dataset.populated) add.open = false;
    add.dataset.populated = room.items.length ? 'yes' : '';
    add.querySelector('summary').textContent = room.items.length ? 'Add more items' : 'Add your first item';
  }
  const bill = $('total');
  const host = room.me.host;
  const count = room.items.reduce((sum, item) => sum + item.quantity, 0);
  $('cart-panel').querySelector('h2').textContent = host ? 'Group cart' : 'My cart · ' + count;
  bill.replaceChildren(el('h3', host ? 'By buyer' : 'Bill details'));
  if (!count) bill.replaceChildren(el('p', host ? 'Waiting for buyer requests.' : 'Your cart is empty.'));
  if (host) {
    for (const [id, total] of totals) {
      const payment = room.payments.find(p => p.buyer === id);
      bill.append(billLine(total.name + (payment ? ' · ' + payment.status : ''), price(total.agreed)));
      if (total.pending) bill.append(billLine('Awaiting approval', price(total.pending)));
    }
  } else if (count) {
    bill.append(billLine('Agreed items', price(agreed)));
    if (pending) bill.append(billLine('Awaiting approval', price(pending)));
    const payment = room.payments[0];
    if (payment) {
      bill.append(billLine('Test payment · ' + payment.status, price(payment.amount)));
      if (payment.refund) bill.append(billLine('Refund', '−' + price(payment.refund)));
      bill.append(billLine('Net paid', price(payment.amount - (payment.refund || 0)), true));
    } else if (room.stage !== 'open') {
      bill.append(billLine('Cart closed', 'No payment'));
    } else {
      bill.append(billLine(unpriced ? 'Priced subtotal' : pending ? 'Quoted total' : 'To pay', price(agreed + pending), true));
      if (!pending && !unpriced) {
        const jump = el('a', room.checkoutPending ? 'Check payment status →' : 'Review checkout →', 'checkout-link');
        jump.href = '#order-flow';
        bill.append(jump);
      }
    }
  }
  if (unpriced) bill.append(billLine('Waiting for a price', String(unpriced)));
  // Leave unchanged cards mounted so polling preserves focus, draft prices and selected files.
  const list = $('items');
  const ids = new Set(room.items.map(item => 'item-' + item.id));
  for (const child of [...list.children]) {
    if (!ids.has(child.id)) {
      itemPhotos.delete(child.id.slice(5));
      const oldThumb = child.querySelector('.cart-thumb');
      if (oldThumb) thumbnailLoader?.unobserve(oldThumb);
      child.remove();
    }
  }
  const editable = !$('item-form').hidden;
  room.items.forEach((item, index) => {
    const signature = JSON.stringify([item, room.stage, editable]);
    const previous = list.children[index];
    if (previous?.dataset.signature === signature) return;
    const card = el('article', '', 'entry');
    card.dataset.signature = signature;
    card.id = 'item-' + item.id;
    list.insertBefore(card, previous || null);
    if (previous?.id === card.id) {
      const oldThumb = previous.querySelector('.cart-thumb');
      if (oldThumb) thumbnailLoader?.unobserve(oldThumb);
      previous.remove();
    }
    const heading = el('div', '', 'cart-product');
    const info = el('div', '');
    info.append(el('strong', item.name), el('p', (host ? item.buyerName + ' · ' : '') + item.status));
    const cost = el('div', '', 'cart-cost');
    const stepper = el('div', '', 'cart-qty');
    const qty = el('strong', editable ? String(item.quantity) : 'Qty ' + item.quantity);
    stepper.append(qty);
    if (editable) {
      for (const delta of [-1, 1]) {
        const change = el('button', delta < 0 ? '−' : '+');
        change.type = 'button';
        change.setAttribute('aria-label', (delta < 0 ? 'Decrease ' : 'Increase ') + item.name + ' quantity');
        const quantity = item.quantity + delta;
        change.disabled = quantity < 1 || quantity > 20;
        change.onclick = async () => {
          if (item.status !== 'Requested' && !confirm('Changing quantity clears this price and requests a new quote. Continue?')) return;
          stepper.inert = true;
          try { await action({ action: 'edit-item', item: item.id, quantity }); }
          catch (error) { feedback(error.message); }
          finally { stepper.inert = false; }
        };
        if (delta < 0) stepper.prepend(change);
        else stepper.append(change);
      }
    }
    cost.append(stepper, el('strong', item.paise === undefined ? '—' : price(item.paise)));
    const thumb = $('cart-thumb')?.firstElementChild?.cloneNode(true);
    if (thumb) heading.append(thumb);
    heading.append(info, cost);
    card.append(heading);
    const link = el('a', 'Open product ↗');
    if (item.link) {
      link.href = item.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const product = el('p', '');
      product.append(link);
      info.append(product);
    }

    if (item.hasImage) {
      const details = el('details', '');
      const photo = el('img', '', 'proof');
      photo.alt = item.name + ' screenshot';
      const status = el('p', '');
      details.append(el('summary', 'View screenshot'), status);
      details.open = !item.link;
      async function loadPhoto() {
        if (photo.src || status.textContent === 'Loading screenshot…') return;
        status.textContent = 'Loading screenshot…';
        try {
          if (!itemPhotos.has(item.id)) {
            itemPhotos.set(item.id, api(roomPath, { action: 'item-image', item: item.id }, localStorage.getItem(tokenKey(roomId)))
              .then(result => result.image).catch(error => { itemPhotos.delete(item.id); throw error; }));
          }
          photo.src = await itemPhotos.get(item.id);
          status.textContent = '';
          details.append(photo);
          if (thumb) thumb.replaceChildren(photo.cloneNode());

        } catch (error) { status.textContent = error.message; }
      }
      details.addEventListener('toggle', () => { if (details.open) loadPhoto(); });
      if (thumb) {
        details.open = false;
        if (thumbnailLoader) {
          thumb.addEventListener('preview', loadPhoto, { once: true });
          thumbnailLoader.observe(thumb);
        } else loadPhoto();
      }
      card.append(details);
    }
    if (item.status === 'Offered') {
      card.append(el('p', 'Host quote ' + price(item.originalPaise) + ' · ' +
        (item.customOffer ? 'Custom offer ' : 'Buyer offer ') + price(item.paise)));
      if (host) {
        for (const [name, text] of [['accept-offer', 'Accept offer · ' + price(item.paise)], ['reject-offer', 'Reject · keep ' + price(item.originalPaise)]]) {
          const decision = el('form', '', 'stack');
          decision.append(el('button', text));
          onSubmit(decision, () => action({ action: name, item: item.id, quote: item.quote }));
          card.append(decision);
        }
      } else card.append(el('p', 'Waiting for host approval.'));
    }
    if (editable) card.append(requestControls(item));
    if (item.status === 'Offered') return;
    if (item.status === 'Agreed' || room.stage !== 'open' || (!room.me.host && !editable)) return;
    const form = el('form', '', 'row');
    if (room.me.host) {
      const amount = document.createElement('input');
      amount.name = 'amount';
      amount.setAttribute('aria-label', 'Total for ' + item.name + ' in rupees');
      amount.placeholder = 'Total (₹)';
      amount.inputMode = 'decimal';
      amount.required = true;
      if (item.paise !== undefined) amount.value = (item.paise / 100).toFixed(2);
      form.append(amount, el('button', 'Send total'));
      onSubmit(form, data => action({ action: 'quote', item: item.id, amount: data.amount }));
      card.append(form);
    } else if (item.status === 'Quoted') {
      form.append(el('button', 'Agree to ' + currency.format(item.paise / 100)));
      onSubmit(form, () => action({ action: 'accept', item: item.id, quote: item.quote }));
      card.append(form);
    }
  });
}

let searchRevision = 0;
async function changeArea(name, coordinates) {
  if (!name || (name.toLowerCase() === 'current area' && !coordinates))
    throw new Error('Enter an area name or use device location.');
  area = name;
  point = coordinates;
  nearbySnapshot = undefined;
  $('nearby').hidden = true;
  await nearby();
}
onSubmit($('area-form'), async data => {
  ++searchRevision;
  const name = data.area.trim();
  await changeArea(name, name.toLowerCase() === 'current area' ? point : null);
  if (!point) sessionStorage.setItem('commoncart-area', area);
});
$('area').value = sessionStorage.getItem('commoncart-area') || '';
$('locate').addEventListener('click', () => {
  feedback();
  if (!navigator.geolocation || !window.isSecureContext) {
    return feedback('Device location requires HTTPS or localhost. Enter an area to continue.');
  }
  $('locate').disabled = true;
  const search = ++searchRevision;
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    if (search !== searchRevision) { $('locate').disabled = false; return; }
    $('area').value = 'Current area';
    try { await changeArea('Current area', { lat: Math.round(coords.latitude * 100) / 100, lon: Math.round(coords.longitude * 100) / 100 }); }
    catch (error) { feedback(error.message); }
    finally { $('locate').disabled = false; }
  }, () => {
    $('locate').disabled = false;
    if (search === searchRevision) feedback('Location is unavailable. Enter an area to continue.');
  }, { timeout: 10000 });
});
$('start').addEventListener('click', () => showEditor('host'));
$('request').addEventListener('click', () => showEditor('request'));
$('cancel').addEventListener('click', () => $('editor').close());
onSubmit($('listing-form'), async data => {
  if (mode === 'host') {
    const request = { ...data, area, point, listed: data.listed === 'on' };
    if (crypto.randomUUID) request.requestId = crypto.randomUUID();
    const result = (request.requestId && await discoveryLive?.createRoom(request)) || await api('/api/rooms', request);
    localStorage.setItem(tokenKey(result.room.id), result.token);
    $('editor').close();
    roomId = result.room.id;
    roomPath = '/api/rooms/' + encodeURIComponent(roomId);
    history.pushState(null, '', location.pathname + '?room=' + roomId);
    window.addEventListener('popstate', () => location.reload(), { once: true });
    discoveryLive?.close();
    openRoom(result.room);
  } else {
    await api('/api/requests', { area, point, store: data.store });
    $('editor').close();
    await nearby();
  }
}, $('editor-notice'));
onSubmit($('join'), async () => {
  const button = $('join').querySelector('button');
  button.textContent = 'Joining…';
  try { await action({ action: 'join' }); }
  finally { button.textContent = 'Join order'; }
});
$('room-switch').setAttribute('aria-live', 'polite');
for (const view of ['chat', 'cart', 'track']) {
  $(view + '-switch').addEventListener('click', () => {
    $('room-body').classList.toggle('show-cart', view !== 'chat');
    $('room-body').classList.toggle('tracking', view === 'track');
    for (const button of $('room-switch').querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.id === view + '-switch'));
    sessionStorage.setItem('cartup-panel-' + roomId, view);
    updateActivity();
  });
}
onSubmit($('message-form'), async (data, form) => { await action({ ...data, action: 'message' }); form.reset(); });
onSubmit($('item-form'), async ({ photo, ...data }, form) => {
  const image = photo?.size ? await proofData(photo) : '';
  await action({ ...data, image, action: 'item' });
  form.reset();
  if ($('add-request')) $('add-request').open = false;
});
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('invite').value); feedback('Invite link copied.'); }
  catch { $('invite').select(); feedback('Copy the selected invite link.'); }
});

$('startup').hidden = true;
let registering;
function setAuthMode(signup) {
  registering = signup;
  $('signup').setAttribute('aria-pressed', String(signup));
  $('login').setAttribute('aria-pressed', String(!signup));
  $('auth-submit').textContent = signup ? 'Create account →' : 'Log in →';
  $('auth-form').elements.email.placeholder = signup ? 'you@example.com' : 'Email or username';
  $('auth-name').hidden = !registering;
  $('auth-identifier').textContent = registering ? 'Email' : 'Email or username';
  $('auth-form').elements.email.type = registering ? 'email' : 'text';
  $('auth-form').elements.name.required = registering;
  $('auth-form').elements.password.autocomplete = registering ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}
$('signup').onclick = () => setAuthMode(true);
$('login').onclick = () => setAuthMode(false);
setAuthMode(!location.search);
onSubmit($('auth-form'), async data => {
  const result = await api(registering ? '/api/register' : '/api/login', data);
  sessionStorage.setItem('commoncart-session', result.token);
  location.reload();
}, $('auth-error'));
$('logout').addEventListener('click', async () => {
  try { await api('/api/logout', {}); }
  catch (error) { feedback(error.message); return; }
  sessionStorage.removeItem('commoncart-session');
  location.replace('./');
});
let account;
try { if (sessionStorage.getItem('commoncart-session')) account = (await api('/api/session')).user; }
catch (error) { $('auth-error').textContent = error.message; }
const signedIn = Boolean(account);
$('authentication').hidden = signedIn;
$('account-actions').hidden = !signedIn;
$('support-link').hidden = !account?.isAdmin;
$('application').hidden = !signedIn;
// Schedule after completion to avoid overlapping requests on slow connections.
function poll(task, failed, immediate = false, interval = () => 2500) {
  let timer, running = false, queued = false, failures = 0;
  const schedule = () => {
    const baseline = typeof interval === 'function' ? interval() : interval;
    timer = setTimeout(tick, failures ? Math.min(baseline * 2 ** failures, 30000) : baseline);
  };
  async function tick() {
    clearTimeout(timer);
    if (document.hidden) return;
    if (running) { queued = true; return; }
    running = true;
    try { await task(); failures = 0; }
    catch (error) { failures = Math.min(failures + 1, 4); failed(error); }
    finally {
      running = false;
      if (queued) { queued = false; tick(); }
      else if (!document.hidden) schedule();
    }
  }
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) tick();
  });
  if (immediate) tick();
  else schedule();
  return tick;
}
if (signedIn) startApplication();
function startApplication() {
function checkIn() {
  api('/api/requests/presence', {}, undefined, AbortSignal.timeout(10000)).catch(() => {});
}
checkIn();
setInterval(checkIn, 60000);
window.addEventListener('pageshow', event => { if (event.persisted) checkIn(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIn(); });
if (!roomId && new URLSearchParams(location.search).has('profile')) {
  $('discovery').hidden = true;
  $('account-actions').hidden = true;
  $('profile-name').textContent = account.name;
  $('profile').hidden = false;
  poll(loadOrders, () => {
    $('orders-error').textContent = 'Could not refresh orders. Retrying…';
  }, true, 30000);
} else if (new URLSearchParams(location.search).has('support')) {
  $('discovery').hidden = true;
  if (!account.isAdmin) {
    feedback('The Support Desk is available to the admin account only.');
    return;
  }
  $('support').hidden = false;
  onSubmit($('support-form'), () => loadSupport(api));
  loadSupport(api).catch(error => feedback(error.message));
  poll(async () => {
    await loadSupport(api, { live: true });
    $('support-live').textContent = 'Room activity updates automatically';
  }, () => { $('support-live').textContent = 'Live updates interrupted. Retrying…'; });
} else if (roomId) {
  openRoom();
} else {
  const refresh = poll(async () => {
    if (!roomId && area && !$('nearby').hidden && !$('editor').open) await nearby();
  }, () => updateNearbyStatus('Connection interrupted. Retrying…'), false, () => discoveryLive?.isReady() ? 10000 : 2500);
  discoveryLive = subscribeLive(undefined, refresh);
  poll(async () => {
    if (roomId || $('editor').open) return;
    const { orders } = await api('/api/my-orders');
    if (roomId) return;
    const ownOrders = orders.filter(order => order.hosting && !order.closed && order.stage !== 'expired');
    $('hosting-now').hidden = !ownOrders.length;
    $('hosting-list').replaceChildren(...ownOrders.map(order => {
      const card = el('article', '', 'entry');
      const link = el('a', 'Manage order');
      link.href = location.pathname + '?room=' + order.id;
      card.append(el('h3', order.store), el('p', order.pickup), link);
      return card;
    }));
  }, error => feedback(error.message), true, 10000);
}
}

function openRoom(initialRoom) {
  $('discovery').hidden = true;
  $('room').hidden = false;
  if (initialRoom) showRoom(initialRoom);
  if (sessionStorage.getItem('cartup-panel-' + roomId) === 'cart') $('cart-switch').click();
  let loadingTrust = false;
  async function loadTrust() {
    if (document.hidden || !$('room-info').open || loadingTrust) return;
    loadingTrust = true;
    try {
      const { trust } = await api(roomPath + '?trust=1', undefined, localStorage.getItem(tokenKey(roomId)));
      const panel = $('room-trust');
      panel.replaceChildren(...trust.map(score => {
        const percent = (good, total) => total ? Math.round(100 * good / total) + '%' : 'New';
        const rating = score.ratings ? ' · Buyer rating ' + (score.ratingTotal / score.ratings).toFixed(1) + '/5 (' + score.ratings + ')' : '';
        const history = score.host
          ? 'Host trust ' + percent(score.successful, score.attempted) + ' · ' + score.attempted + ' locked, ' +
            score.confirmed + ' confirmed, ' + score.successful + ' completed' + rating
          : 'Buyer trust ' + percent(score.clean, score.paid) + ' · ' + score.paid + ' paid, ' + score.clean + ' collected without a report';
        return el('p', score.name + ' · ' + history);
      }));
    } catch { /* Keep the room usable while history is unavailable. */ }
    finally { loadingTrust = false; }
  }
  const interrupted = 'Room updates interrupted. Retrying…';
  let roomLive;
  const refresh = poll(async () => {
    const revision = roomRevision;
    const result = await api(roomPath + (roomVersion ? '?version=' + roomVersion : ''), undefined, localStorage.getItem(tokenKey(roomId)));
    if ($('notice').textContent === interrupted) feedback();
    if (revision === roomRevision && result.room) {
      const changed = !room || room.stage !== result.room.stage;
      showRoom(result.room);
      roomVersion = result.version;
      if (changed) loadTrust();
    }
  }, error => feedback(room ? interrupted : error.message), true, () => {
    const deadline = room?.stage === 'locked' ? room.deadline : room?.stage === 'open' ? room.placementDeadline : null;
    if (!roomLive?.isReady()) return 2500;
    return deadline ? Math.max(1000, Math.min(10000, deadline - Date.now())) : 10000;
  });
  function connectRoom() {
    if (room?.me && !roomLive) roomLive = subscribeLive(roomId, refresh);
  }
  document.addEventListener('roomview', connectRoom);
  connectRoom();
  $('room-info').addEventListener('toggle', loadTrust);
  setInterval(loadTrust, 30000);
  setInterval(() => updateClock(room), 1000);
}
