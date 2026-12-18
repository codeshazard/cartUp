const $ = id => document.getElementById(id);
const select = (node, active) => node.setAttribute('aria-pressed', String(active));
const theme = $('appearance');
function paint(light) {
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  theme.setAttribute('aria-label', light ? 'Use dark mode' : 'Use light mode');
}
paint(localStorage.getItem('cartup-stitch') !== 'dark');
theme.onclick = () => {
  paint(document.documentElement.dataset.theme !== 'light');
  localStorage.setItem('cartup-stitch', document.documentElement.dataset.theme);
};

const params = new URLSearchParams(location.search);
$('back').hidden = !params.has('room') && !params.has('support') && !params.has('profile');
function mapMode(map) {
  select($('show-map'), map);
  select($('show-list'), !map);
  document.querySelector('.map-panel').hidden = !map;
  $('list-panel').hidden = map;
}
$('show-map').onclick = () => mapMode(true);
$('show-list').onclick = () => mapMode(false);
$('map').addEventListener('click', event => {
  if (event.target.closest('.map-pin')) {
    mapMode(false);
    queueMicrotask(() => $('list').querySelector('.highlight')?.scrollIntoView({block:'nearest'}));
  }
}, true);
new MutationObserver(() => {
  $('count').textContent = $('list').querySelectorAll('article a').length + ' active';
}).observe($('list'), {childList:true});
document.addEventListener('listing', ({detail:{card,entry,isOrder}}) => {
  if (!isOrder) return;
  card.querySelector('h4').textContent = entry.store;
  card.querySelector('p').textContent = entry.pickup;
  const meta = document.createElement('small');
  meta.textContent = 'Host: ' + entry.host + ' · ' + entry.time;
  const link = card.querySelector('a');
  link.before(meta);
  link.textContent = 'Open order →';
  card.dataset.store = entry.store;
});
const store = $('listing-form').elements.store;
store.hidden = true;
const stores = document.querySelector('.stores');
store.parentElement.after(stores);
for (const option of store.options) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = option.text;
  button.onclick = () => { store.value = option.value; updateStores(); };
  stores.append(button);
}
function visibility(listed) {
  $('listing-form').elements.listed.checked = listed;
  select($('public-room'), listed);
  select($('private-room'), !listed);
}
$('public-room').onclick = () => visibility(true);
$('private-room').onclick = () => visibility(false);
function updateStores() {
  visibility(false);
  [...stores.children].forEach((button,i) => select(button, i === store.selectedIndex));
}
updateStores();
$('listing-form').addEventListener('reset', () => queueMicrotask(updateStores));

$('invite-action').onclick = async () => {
  if (navigator.share) {
    try { await navigator.share({title:'CartUp',url:location.href}); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  $('room-info').open = true;
  $('copy').click();
};
let deadline;
function timer() {
  const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  $('timer').hidden = !deadline;
  if (deadline) $('timer').textContent = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0') + ' left';
}
setInterval(() => { if (new URLSearchParams(location.search).has('room')) timer(); }, 1000);
document.addEventListener('roomview', ({detail:r}) => {
  $('back').hidden = false;
  const host = r.me.host;
  $('room-title').textContent = host ? 'Manage ' + r.store + ' order' : r.store + ' with ' + r.host;
  $('room-role').textContent = host ? 'You’re hosting · Review requests, quote prices and manage pickup.' : 'You’re buying · Add your items, review your quote and track pickup.';
  const track = !host && ['locked','placed'].includes(r.stage);
  const previous = sessionStorage.getItem('cartup-panel-' + r.id);
  if (track && $('track-switch').hidden && previous !== 'chat') $('track-switch').click();
  if (!track && (!previous || previous === 'track')) $('cart-switch').click();
  $('track-switch').hidden = !track;
  $('room-body').classList.toggle('has-tracking', track);
  $('host-name').textContent = (host ? 'Host view' : 'Host: ' + r.host) + ' · Room details';
  $('invite-action').hidden = !host || !r.canJoin;
  deadline = r.stage === 'locked' ? r.deadline : r.stage === 'open' ? r.placementDeadline : null;
  timer();
  const cart = $('cart-panel');
  cart.dataset.role = host ? 'host' : 'buyer';
  $('room').dataset.stage = r.stage;
  if (r.stage !== 'open' && $('order-flow').parentElement !== $('room-body')) {
    cart.before($('order-flow'));
  }
  $('room').classList.toggle('reporting', r.payments.some(p => p.report && p.report.status !== 'resolved'));
  $('order-flow').querySelector('h2').textContent = r.stage === 'placed' && r.payments.length && r.payments.every(p=>p.handoffAt || p.status !== 'Held') ? 'Payments & support' : host && r.stage === 'placed' && !r.closed && r.delivery ? (r.delivery.readyAt ? 'Manage pickup' : 'Manage delivery') : $('room').classList.contains('reporting') ? 'Report & support' : r.stage === 'placed' && (!r.delivery || r.delivery.readyAt != null) ? 'Pickup & handoff' : 'Order tracking';
  queueMicrotask(() => {
    cart.querySelector('h2').textContent = host ? 'Group cart' : 'My cart';
    const count = r.items.reduce((sum,i) => sum + i.quantity,0);
    $('qty').textContent = host ? '' : count + (count === 1 ? ' item' : ' items');
    if (r.items.length) $('add-request').querySelector('summary').textContent = 'Add more items';
    const total = $('total');
    if (host && r.items.length) {
      const buyers = [...new Set(r.items.map(i=>i.buyer))];
      let index = 0;
      for (const id of buyers) {
        const line = total.querySelectorAll('.bill-line')[index++];
        const payment = r.payments.find(p=>p.buyer===id);
        if (!line?.firstChild) continue;
        line.firstChild.textContent = r.items.find(i=>i.buyer===id).buyerName;
        const status = document.createElement('small');
        status.className = payment ? 'paid' : 'due';
        status.textContent = payment?.status === 'Held' ? 'Paid' : payment?.status || 'Unpaid';
        line.firstChild.append(status);
        if (r.items.some(i=>i.buyer===id && ['Quoted','Offered'].includes(i.status))) index++;
      }
    }
    const final = r.items.length && r.items.every(i=>i.status==='Agreed');
    cart.classList.toggle('final', Boolean(final));
    if (final && host) {
      const summary = $('shopping-summary');
      summary.querySelector('p').textContent = '✓ All prices agreed';
      summary.querySelector('h3').textContent = 'Final cart';
      summary.querySelector('h3').dataset.units = count + (count===1?' unit':' units');
    }
    const extra = $('extra');
    const secondary = host ? $('items') : $('shopping-summary');
    const groupDetails = host ? final : !secondary.hidden;
    extra.hidden = !groupDetails;
    if (groupDetails) {
      if (secondary.parentElement !== extra) extra.append(secondary);
      extra.querySelector('summary').textContent = host ? 'View individual requests' : 'View group cart';
    } else if (secondary.parentElement === extra) {
      extra.after(secondary);
      extra.open = false;
    }
    const showPurchase = r.stage === 'open' && (host || !!$('order-controls').querySelector('.pay-track'));
    $('room').classList.toggle('purchase', showPurchase);
    $('timeline').hidden = !['locked', 'placed'].includes(r.stage);
    if (!$('timeline').hidden) {
      const stages = ['Prices agreed', 'Payments held', 'Order locked', 'Order placed', 'Pickup complete'];
      const done = r.stage === 'locked' ? 3 : r.payments.length && r.payments.every(p => p.handoffAt) ? 5 : 4;
      if (r.closed && done !== 5) stages[4] = 'Order settled';
      if (r.delivery && !r.closed) {
        if (r.delivery.dispatchedAt) stages.splice(-1,0,'Out for delivery');
        stages.splice(-1,0,'Ready for pickup');
      }
      const completed = done + (!r.closed && r.delivery?.dispatchedAt ? 1 : 0) + (!r.closed && r.delivery?.readyAt ? 1 : 0);
      $('timeline').replaceChildren(...stages.map((text,i) => {
        const li = document.createElement('li');
        li.textContent = (i < completed || r.closed ? '✓ ' : '○ ') + text;
        li.className = i < completed || r.closed ? 'complete' : '';
        return li;
      }));
    }
    const lock = $('order-controls').querySelector('button');
    if (host && lock && r.stage === 'open') {
      lock.textContent = 'Lock order →';
      lock.title = 'Starts the proof deadline of up to two minutes';
      if (!lock.disabled) $('order-status').textContent = r.payments.length + ' of ' + r.payments.length + ' buyers paid · Up to 2 min for proof';
    }
    for (const card of $('items').children) {
      const item = r.items.find(i=>'item-'+i.id===card.id);
      if (!item) continue;
      card.dataset.state = item.status;
      const link = card.querySelector('.cart-product a');
      if (link) link.textContent = 'Product link';
      const decline = card.querySelector('.cart-product ~ div .row form:nth-of-type(2) button');
      if (decline) decline.textContent = 'Decline quote';
    }
  });
});
try {
  await import('./app.js');
  $('reveal').onclick = () => {
    const input = $('auth-form').elements.password;
    input.type = input.type === 'password' ? 'text' : 'password';
    $('reveal').textContent = input.type === 'password' ? 'Show password' : 'Hide password';
  };
} catch {
  $('startup').hidden = false;
  $('startup').querySelector('p').textContent = 'Could not load CartUp. Refresh to retry.';
}
