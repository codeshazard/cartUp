import { renderCheckout, updateClock, loadSupport, proofData } from './checkout.js';
const $ = id => document.getElementById(id);
const dataOf = form => Object.fromEntries(new FormData(form));
const roomId = new URLSearchParams(location.search).get('room');
const roomPath = '/api/rooms/' + encodeURIComponent(roomId);
const tokenKey = id => 'commoncart-room-' + id;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
let area = '';
let point = null;
let mode;
let room;
let shownMessages = '';
let shownItems = '';
let nearbyRevision = 0;
let nearbySnapshot;
let roomRevision = 0;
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
  const session = localStorage.getItem('commoncart-session');
  if (session) headers['X-CommonCart-Session'] = session;
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const target = new URL(path, location.origin);
  target.searchParams.set('route', target.pathname.slice('/api/'.length));
  target.pathname = '/api/gateway';
  const response = await fetch(target, { method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined, signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
function feedback(message = '') { $('notice').textContent = message; }
function onSubmit(form, handler, notice = $('notice')) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.submitter;
    if (button) button.disabled = true;
    notice.textContent = '';
    try { await handler(dataOf(form), form); }
    catch (error) { notice.textContent = error.message; }
    finally { if (button) button.disabled = false; }
  });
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
        link.href = '/?room=' + entry.id;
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
  for (const name of ['pickup', 'time', 'pickupEnds']) $('listing-form').elements[name].required = mode === 'host';
  $('editor-title').textContent = mode === 'host' ? 'Start an order' : 'Ask for a host';
  $('publish').textContent = mode === 'host' ? 'Create room' : 'Post request';
  $('editor').showModal();
}
async function action(data) {
  ++roomRevision;
  const result = await api(roomPath, data, localStorage.getItem(tokenKey(roomId)));
  ++roomRevision;
  if (result.token) localStorage.setItem(tokenKey(roomId), result.token);
    if (result.room) showRoom(result.room);
    return result;
}
const itemPhotos = new Map();
function renderShoppingSummary(room) {
  const summary = $('shopping-summary');
  const groups = new Map();
  if (room.me.host) for (const item of room.items) {
    if (item.status !== 'Agreed') continue;
    const key = item.link && !item.hasImage ? item.link : item.id;
    const group = groups.get(key) || { item, quantity: 0 };
    group.quantity += item.quantity;
    groups.set(key, group);
  }
  summary.hidden = !groups.size;
  if (summary.hidden) return;
  const list = el('ul', '');
  for (const { item, quantity } of groups.values()) {
    const line = el('li', quantity + ' × ');
    const product = el('a', item.name);
    product.href = item.link || '#item-' + item.id;
    if (item.link) {
      product.target = '_blank';
      product.rel = 'noopener noreferrer';
    }
    line.append(product);
    if (item.hasImage) {
      const preview = el('a', ' Screenshot');
      preview.href = '#item-' + item.id;
      preview.addEventListener('click', () => {
        const details = document.getElementById('item-' + item.id)?.querySelector('details');
        if (details) details.open = true;
      });
      if (item.link) line.append(preview);
    }
    list.append(line);
  }
  summary.replaceChildren(el('h3', 'Shopping list'), el('p', 'Agreed requests across all buyers.'), list);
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
  $('members').textContent = room.people.map(person => person.name).join(', ');
  const messages = JSON.stringify(room.messages);
  if (messages !== shownMessages) {
    shownMessages = messages;
    const log = $('messages');
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    const previousScroll = log.scrollTop;
    log.replaceChildren(...room.messages.map(message => el('p', message.name + ' · ' + message.text, 'entry')));
    if (!room.messages.length) log.append(el('p', 'No messages yet.'));
    log.scrollTop = atEnd ? log.scrollHeight : previousScroll;
  }
  const items = JSON.stringify([room.items, room.stage, room.checkoutPending, room.payments.map(payment => payment.buyer)]);
  if (items === shownItems) return;
  shownItems = items;
  renderShoppingSummary(room);
  $('item-form').hidden = room.me.host || room.stage !== 'open' || room.checkoutPending || room.payments.length > 0;
  const totals = new Map();
  let agreed = 0, pending = 0, unpriced = 0;
  for (const item of room.items) {
    const total = totals.get(item.buyer) || { name: item.buyerName, agreed: 0, pending: 0 };
    if (item.status === 'Agreed') { agreed += item.paise; total.agreed += item.paise; }
    else if (item.status === 'Quoted') { pending += item.paise; total.pending += item.paise; }
    else unpriced++;
    totals.set(item.buyer, total);
  }
  const price = value => currency.format(value / 100);
  $('total').replaceChildren(el('strong', (room.me.host ? 'Room agreed total' : 'Your agreed total') + ' · ' + price(agreed)),
    el('p', 'Awaiting approval · ' + price(pending) + (unpriced ? ' · ' + unpriced + ' unpriced' : '')));
  if (room.me.host) for (const total of totals.values()) {
    $('total').append(el('p', total.name + ' · ' + price(total.agreed) + ' agreed · ' + price(total.pending) + ' awaiting approval'));
  }
  $('items').replaceChildren(...room.items.map(item => {
    const card = el('article', '', 'entry');
    card.id = 'item-' + item.id;
    card.append(el('strong', item.name));
    const link = el('a', 'Open product ↗');
    if (item.link) {
      link.href = item.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const product = el('p', '');
      product.append(link);
      card.append(product);
    }
    card.append(el('p', item.buyerName + ' · Qty ' + item.quantity + ' · ' + item.status +
      (item.paise === undefined ? '' : ' · ' + currency.format(item.paise / 100))));
    if (item.hasImage) {
      const details = el('details', '');
      const photo = el('img', '', 'proof');
      photo.alt = item.name + ' screenshot';
      const status = el('p', '');
      details.append(el('summary', 'View screenshot'), status);
      details.open = room.me.host && !item.link;
      details.addEventListener('toggle', async () => {
        if (!details.open || photo.src || status.textContent === 'Loading screenshot…') return;
        status.textContent = 'Loading screenshot…';
        try {
          if (!itemPhotos.has(item.id)) {
            itemPhotos.set(item.id, api(roomPath, { action: 'item-image', item: item.id }, localStorage.getItem(tokenKey(roomId)))
              .then(result => result.image).catch(error => { itemPhotos.delete(item.id); throw error; }));
          }
          photo.src = await itemPhotos.get(item.id);
          status.textContent = '';
          details.append(photo);
        } catch (error) { status.textContent = error.message; }
      });
      card.append(details);
    }
    if (item.status === 'Agreed' || room.stage !== 'open') return card;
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
    return card;
  }));
}

onSubmit($('area-form'), async data => {
  area = data.area.trim();
  sessionStorage.setItem('commoncart-area', area);
  await nearby();
});
$('area').value = sessionStorage.getItem('commoncart-area') || '';
$('locate').addEventListener('click', () => {
  feedback();
  if (!navigator.geolocation || !window.isSecureContext) {
    return feedback('Device location requires HTTPS or localhost. Enter an area to continue.');
  }
  $('locate').disabled = true;
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    point = { lat: Math.round(coords.latitude * 100) / 100, lon: Math.round(coords.longitude * 100) / 100 };
    area = $('area').value.trim() || 'Current area';
    $('area').value = area;
    try { await nearby(); }
    catch (error) { feedback(error.message); }
    finally { $('locate').disabled = false; }
  }, () => {
    $('locate').disabled = false;
    feedback('Location is unavailable. Enter an area to continue.');
  }, { timeout: 10000 });
});
$('start').addEventListener('click', () => showEditor('host'));
$('request').addEventListener('click', () => showEditor('request'));
$('cancel').addEventListener('click', () => $('editor').close());
onSubmit($('listing-form'), async data => {
  if (mode === 'host') {
    const result = await api('/api/rooms', { ...data, area, point, pickupEnds: new Date(data.pickupEnds).getTime(), listed: data.listed === 'on' });
    localStorage.setItem(tokenKey(result.room.id), result.token);
    location.assign('/?room=' + result.room.id);
  } else {
    await api('/api/requests', { area, point, store: data.store });
    $('editor').close();
    await nearby();
  }
}, $('editor-notice'));
onSubmit($('join'), data => action({ ...data, action: 'join' }));
for (const [id, cart] of [['chat-switch', false], ['cart-switch', true]]) {
  $(id).addEventListener('click', () => {
    $('room-body').classList.toggle('show-cart', cart);
    $('chat-switch').setAttribute('aria-pressed', String(!cart));
    $('cart-switch').setAttribute('aria-pressed', String(cart));
  });
}
onSubmit($('message-form'), async (data, form) => { await action({ ...data, action: 'message' }); form.reset(); });
onSubmit($('item-form'), async ({ photo, ...data }, form) => {
  const image = photo?.size ? await proofData(photo) : '';
  await action({ ...data, image, action: 'item' });
  form.reset();
});
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('invite').value); feedback('Invite link copied.'); }
  catch { $('invite').select(); feedback('Copy the selected invite link.'); }
});

$('startup').hidden = true;
let registering = false;
$('auth-switch').addEventListener('click', () => {
  registering = !registering;
  $('auth-title').textContent = $('auth-submit').textContent = registering ? 'Create account' : 'Sign in';
  $('auth-switch').textContent = registering ? 'Back to sign in' : 'Create an account';
  $('auth-name').hidden = !registering;
  $('auth-identifier').textContent = registering ? 'Email' : 'Email or username';
  $('auth-form').elements.email.type = registering ? 'email' : 'text';
  $('auth-form').elements.name.required = registering;
  $('auth-form').elements.password.autocomplete = registering ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
});
onSubmit($('auth-form'), async data => {
  const result = await api(registering ? '/api/register' : '/api/login', data);
  localStorage.setItem('commoncart-session', result.token);
  location.reload();
}, $('auth-error'));
$('logout').addEventListener('click', async () => {
  try { await api('/api/logout', {}); }
  catch (error) { feedback(error.message); return; }
  localStorage.removeItem('commoncart-session');
  location.reload();
});
let account;
try { account = (await api('/api/session')).user; }
catch (error) { $('auth-error').textContent = error.message; }
const signedIn = Boolean(account);
$('authentication').hidden = signedIn;
$('account-actions').hidden = !signedIn;
$('support-link').hidden = !account?.isAdmin;
$('application').hidden = !signedIn;
if (signedIn) startApplication();
function startApplication() {
function checkIn() {
  api('/api/requests/presence', {}, undefined, AbortSignal.timeout(10000)).catch(() => {});
}
checkIn();
setInterval(checkIn, 60000);
window.addEventListener('pageshow', event => { if (event.persisted) checkIn(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIn(); });
if (new URLSearchParams(location.search).has('support')) {
  $('discovery').hidden = true;
  if (!account.isAdmin) {
    feedback('The Support Desk is available to the admin account only.');
    return;
  }
  $('support').hidden = false;
  onSubmit($('support-form'), () => loadSupport(api));
  loadSupport(api).catch(error => feedback(error.message));
  let updating = false;
  async function monitorSupport() {
    if (updating || document.hidden) return;
    updating = true;
    try {
      await loadSupport(api, { live: true });
      $('support-live').textContent = 'Room activity updates automatically';
    } catch {
      $('support-live').textContent = 'Live updates interrupted. Retrying…';
    } finally { updating = false; }
  }
  setInterval(monitorSupport, 2500);
  document.addEventListener('visibilitychange', monitorSupport);
} else if (roomId) {
  $('discovery').hidden = true;
  $('room').hidden = false;
  let busy = false;
  let version;
  async function loadTrust() {
    if (document.hidden) return;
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
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    const revision = roomRevision;
    try {
      const result = await api(roomPath + (version ? '?version=' + version : ''), undefined, localStorage.getItem(tokenKey(roomId)));
      if (revision === roomRevision && result.room) {
        const changed = !room || room.stage !== result.room.stage;
        version = result.version;
        showRoom(result.room);
        if (changed) loadTrust();
      }
    } catch (error) { feedback(error.message); }
    finally { busy = false; }
  }
  refresh();
  setInterval(loadTrust, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden && room?.me) refresh(); }, 2500);
  setInterval(() => updateClock(room), 1000);
} else {
  let updatingNearby = false;
  async function monitorNearby() {
    if (updatingNearby || document.hidden || !area || $('nearby').hidden) return;
    updatingNearby = true;
    try { await nearby(); }
    catch { updateNearbyStatus('Connection interrupted. Retrying…'); }
    finally { updatingNearby = false; }
  }
  setInterval(monitorNearby, 2500);
  document.addEventListener('visibilitychange', monitorNearby);
}
}
