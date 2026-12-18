import { createServer } from 'node:http';
import { attachRealtime } from './realtime/socket.mjs';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { connectDatabase } from './storage/database.mjs';
import { networkInterfaces } from 'node:os';
import { checkoutAmount, decide, mayEditCart, orderAction, orderView, placementDeadline, placementWindow, roomClosed, supportCases, updateOrder, validProofImage } from './orders/order.mjs';
import { createRazorpayTest } from './payments/razorpay.mjs';
const razorpay = createRazorpayTest(process.env.RAZORPAY_KEY_ID, process.env.RAZORPAY_KEY_SECRET);
const checkoutInFlight = new Set();

const db = await connectDatabase();
const stores = ['Instamart', 'Blinkit', 'Zepto', 'Other'];
const day = 86400000;
const requestPresenceWindow = 5 * 60 * 1000;
const derive = promisify(scrypt);
const digest = token => createHash('sha256').update(token).digest('hex');
const loginAttempts = new Map();
const adminEmail = 'admin@gmail.com';
const adminName = 'admin';
if (!db.local && process.env.COMMONCART_ADMIN_PASSWORD && !(await db.admin())) {
  const password = process.env.COMMONCART_ADMIN_PASSWORD;
  if (password.length < 12 || password.length > 128) throw new Error('The hosted admin password must contain 12–128 characters.');
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(password, salt, 64)).toString('hex');
  await db.provisionAdmin({ email: adminEmail, name: adminName, salt, hash });
  if (!(await db.admin())) throw new Error('Could not provision the hosted admin.');
}
if (process.argv.includes('--setup-admin')) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  if (password.length < 8 || password.length > 128) throw new Error('Supply an admin password of 8–128 characters on standard input.');
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(password, salt, 64)).toString('hex');
  if (!db.local) throw new Error('Use the hosted admin environment variable for the cloud database.');
  db.local.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.local.prepare('SELECT id FROM users WHERE email=?').get(adminEmail);
    const assigned = db.local.prepare('SELECT user_id FROM support_admin WHERE slot=1').get();
    if (existing && existing.id !== assigned?.user_id) throw new Error('The reserved admin email is already used by another account.');
    const id = existing?.id || randomUUID();
    if (existing) db.local.prepare('UPDATE users SET name=?, salt=?, hash=? WHERE id=?').run(adminName, salt, hash, id);
    else db.local.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run(id, adminEmail, adminName, salt, hash);
    db.local.prepare('INSERT OR REPLACE INTO support_admin VALUES (1, ?)').run(id);
    db.local.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    db.local.exec('COMMIT');
    console.log('Support admin configured.');
  } catch (error) { db.local.exec('ROLLBACK'); throw error; }
  db.local.close();
  process.exit(0);
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function required(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, label + ' is required (up to ' + max + ' characters).');
  return value.trim();
}
function storeName(value) {
  if (!stores.includes(value)) fail(400, 'Choose a store.');
  return value;
}
function location(data) {
  const area = required(data.area, 60, 'Area');
  const point = data.point;
  if (!point) return { area, point: null };
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon) || Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) fail(400, 'Invalid location.');
  return { area, point: { lat: Math.round(point.lat * 100) / 100, lon: Math.round(point.lon * 100) / 100 } };
}
function publicRoom(room) {
  const { id, store, area, point, pickup, time, host, created, listed, stage } = room;
  return { id, store, area, point, pickup, time, host, created, listed, stage, closed: roomClosed(room), closeReason: room.closeReason, placementDeadline: placementDeadline(room), canJoin: roomAcceptsBuyers(room) };
}
const storedBody = Symbol('stored room body');
function decodeRoom(row) {
  const room = typeof row.body === 'string' ? JSON.parse(row.body) : row.body;
  room[storedBody] = row.revision || row.body;
  return room;
}
async function save(room) {
  const version = await db.saveRoom(room, room[storedBody]);
  if (!version) fail(409, 'This room changed. Refresh and retry.');
  room[storedBody] = version;
  if (db.local) publish(room.id);
}
function memberView(room, token) {
  const member = room.members.find(person => person.token === token);
  if (!member) return publicRoom(room);
  const host = member.id === room.hostId;
  return { ...publicRoom(room), ...orderView(room, member), gatewayTest: Boolean(razorpay),
    checkoutPending: Boolean(room.gatewayOrders?.[member.id]), me: { id: member.id, host }, messages: room.messages,
    items: room.items.filter(item => host || item.buyer === member.id).map(({ image, ...item }) => ({ ...item, hasImage: Boolean(image) })),
    people: room.members.map(({ id, name }) => ({ id, name })) };
}
async function roomTrust(room, viewer) {
  const visible = room.members.filter(person => person.userId &&
    (person.id === room.hostId || viewer?.id === room.hostId));
  if (!visible.length) return [];
  const scores = new Map(visible.map(person => [person.userId, {
    name: person.name, host: person.id === room.hostId, attempted: 0, confirmed: 0, successful: 0,
    paid: 0, clean: 0, ratingTotal: 0, ratings: 0
  }]));
  const now = Date.now();
  const clean = payment => Boolean(payment.handoffAt && !payment.report);
  for (const row of await db.trustRooms([...scores.keys()])) {
    const past = decodeRoom(row);
    const payments = past.payments || [];
    for (const person of past.members) {
      const score = scores.get(person.userId);
      if (!score) continue;
      if (person.id === past.hostId) {
        if (past.stage === 'locked' && past.deadline > now) continue;
        score.attempted++;
        if (past.stage === 'placed') {
          score.confirmed++;
          if (payments.length && payments.every(clean)) score.successful++;
        }
        for (const rating of Object.values(past.hostRatings || {})) {
          score.ratingTotal += rating;
          score.ratings++;
        }
      } else {
        const payment = payments.find(entry => entry.buyer === person.id);
        if (!payment) continue;
        score.paid++;
        if (clean(payment)) score.clean++;
      }
    }
  }
  return [...scores.values()];
}
async function payload(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1500000) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch { fail(400, 'Send a valid form.'); }
}
function nearby(entry, area, point) {
  if (area.toLowerCase() !== 'current area' && entry.area.toLowerCase() === area.toLowerCase()) return true;
  return point && entry.point && Math.abs(entry.point.lat - point.lat) <= .02 && Math.abs(entry.point.lon - point.lon) <= .02;
}
function roomAcceptsBuyers(room, now = Date.now()) {
  return room.stage === 'open' && now < placementDeadline(room) &&
    (room.pickupEnds === undefined ? !room.listed : room.pickupEnds > now);
}
function checkCapacity(list, max) {
  if (list.length >= max) fail(409, 'This room has reached its pilot limit.');
}

async function createRoom(user, data) {
  const requestId = data.requestId;
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId))) {
    fail(400, 'Invalid room creation request ID.');
  }
  const id = requestId
    ? digest(user.id + ':' + requestId).slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
    : randomUUID();
  try {
    const host = user.name;
    const member = { id: randomUUID(), token: randomUUID(), name: host, userId: user.id };
    const room = { id, ...location(data), store: storeName(data.store), host, hostId: member.id,
      pickup: required(data.pickup, 90, 'Pickup point'), time: required(data.time, 60, 'Pickup time'),
      listed: data.listed === true, created: Date.now(), members: [member], messages: [], items: [] };
    if (room.listed || data.pickupEnds !== undefined) {
      const end = Number(data.pickupEnds);
      if (!Number.isSafeInteger(end) || end <= Date.now() || end > Date.now() + day) fail(400, 'Choose a pickup end time within the next 24 hours.');
      room.pickupEnds = end;
    }
    updateOrder(room);
    await save(room);
    if (db.local) publish('discovery');
    return { room: memberView(room, member.token), token: member.token };
  } catch (error) {
    if (!requestId) throw error;
    const existing = await db.room(id);
    if (!existing) throw error;
    const room = decodeRoom(existing);
    const host = room.members.find(member => member.id === room.hostId && member.userId === user.id);
    if (!host) throw error;
    updateOrder(room);
    return { room: memberView(room, host.token), token: host.token };
  }
}

async function api(req, url) {
  const session = String(req.headers['x-commoncart-session'] || '');
  const user = /^[a-f0-9]{64}$/.test(session) && await db.session(digest(session), Date.now());
  if (url.pathname === '/api/session' && req.method === 'GET') return { user: user || null };
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    if (user) await db.removeSession(digest(session));
    return { ok: true };
  }
  if (['/api/register', '/api/login'].includes(url.pathname) && req.method === 'POST') {
    const now = Date.now();
    for (const [key, attempt] of loginAttempts) if (attempt.until <= now) loginAttempts.delete(key);
    const ip = process.env.VERCEL ? req.get('x-vercel-forwarded-for') || req.ip : req.ip;
    const attempt = loginAttempts.get(ip) || { count: 0, until: now + 60000 };
    if (++attempt.count > 20) fail(429, 'Too many attempts. Try again in a minute.');
    loginAttempts.set(ip, attempt);
    const data = await payload(req);
    let email = required(data.email, 254, 'Email or username').toLowerCase();
    if (url.pathname === '/api/login' && email === adminName) email = adminEmail;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
    if (typeof data.password !== 'string' || data.password.length < 8 || data.password.length > 128) fail(400, 'Use a password with 8–128 characters.');
    let account = await db.user(email);
    if (url.pathname === '/api/register') {
      if (email === adminEmail) fail(403, 'This email is reserved.');
      const name = required(data.name, 28, 'Display name');
      const salt = randomBytes(16).toString('hex');
      const hash = (await derive(data.password, salt, 64)).toString('hex');
      const id = randomUUID();
      const saved = await db.addUser({ id, email, name, salt, hash });
      if (!saved) fail(409, 'That email already has an account.');
      account = { id, name };
    } else {
      const hash = await derive(data.password, account?.salt || 'invalid-account', 64);
      if (!account || !timingSafeEqual(hash, Buffer.from(account.hash, 'hex'))) fail(401, 'Email or password is incorrect.');
    }
    const token = randomBytes(32).toString('hex');
    await db.addSession(digest(token), account.id, now + 7 * day, now);
    return { user: { id: account.id, name: account.name, isAdmin: account.isAdmin ? 1 : 0 }, token };
  }
  if (!user) fail(401, 'Sign in to continue.');
  const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (url.pathname === '/api/support') {
    if (!user.isAdmin) fail(403, 'The Support Desk is available to the admin account only.');
    if (req.method === 'GET') {
      const roomId = url.searchParams.get('room');
      if (roomId) {
        const row = await db.room(roomId);
        if (!row) fail(404, 'Room not found.');
        const room = decodeRoom(row);
        updateOrder(room);
        const version = digest(JSON.stringify(room));
        if (url.searchParams.get('version') === version) return { version };
        return { version, room: { ...publicRoom(room), deadline: room.deadline, pickupEnds: room.pickupEnds,
          proof: room.proof, hostFlag: room.hostFlag, messages: room.messages, items: room.items,
          members: room.members.map(({ id, name }) => ({ id, name })),
          payments: room.payments.map(({ code, attempts, ...payment }) => payment) } };
      }
      const rooms = (await db.rooms()).map(row => {
        const room = decodeRoom(row);
        updateOrder(room);
        return room;
      });
      const active = rooms.filter(room =>
        room.stage !== 'expired' && !roomClosed(room));
      return { cases: url.searchParams.has('activity') ? [] : rooms.flatMap(supportCases), active: active.map(room => ({
        ...publicRoom(room), entries: room.items.length, messages: room.messages.length, people: room.members.length
      })) };
    }
    if (req.method !== 'POST') fail(405, 'Method not allowed.');
    const data = await payload(req);
    const row = await db.room(String(data.room || ''));
    if (!row) fail(404, 'Room not found.');
    const room = decodeRoom(row);
    updateOrder(room);
    decide(room, data);
    await save(room);
    return { ok: true };
  }
  if (url.pathname === '/api/nearby' && req.method === 'GET') {
    const area = required(url.searchParams.get('area'), 60, 'Area');
    const point = url.searchParams.has('lat') && url.searchParams.has('lon')
      ? location({ area, point: { lat: Number(url.searchParams.get('lat')), lon: Number(url.searchParams.get('lon')) } }).point : null;
    const now = Date.now();
    const [rooms, requests] = await Promise.all([
      db.nearbyRooms(now, placementWindow),
      db.nearbyRequests(now - day, now - requestPresenceWindow)
    ]);
    const inArea = rows => rows.map(decodeRoom).filter(entry => nearby(entry, area, point));
    return {
      rooms: inArea(rooms).filter(room => roomAcceptsBuyers(room, now)).slice(0, 500).map(publicRoom),
      requests: inArea(requests).filter(entry => entry.owner).slice(0, 500)
        .map(({ owner, ...entry }) => ({ ...entry, mine: owner === user.id }))
    };
  }
  if (url.pathname === '/api/rooms' && req.method === 'POST') return createRoom(user, await payload(req));
  if (url.pathname === '/api/requests' && req.method === 'POST') {
    const data = await payload(req);
    const now = Date.now();
    const entry = { id: randomUUID(), ...location(data), store: storeName(data.store), created: now, lastSeen: now, owner: user.id };
    await db.addRequest(entry);
    if (db.local) publish('discovery');
    return { id: entry.id };
  }
  if (url.pathname === '/api/requests/presence' && req.method === 'POST') {
    const now = Date.now();
    await db.refreshRequests(user.id, now, now - requestPresenceWindow);
    return { ok: true };
  }
  if (url.pathname === '/api/requests/withdraw' && req.method === 'POST') {
    const data = await payload(req);
    if (!(await db.withdrawRequest(String(data.id || ''), user.id))) fail(404, 'Your request could not be found.');
    if (db.local) publish('discovery');
    return { ok: true };
  }
  const match = url.pathname.match(/^\/api\/rooms\/([a-f\d-]{36})$/);
  if (!match) fail(404, 'Page not found.');
  const data = req.method === 'POST' ? await payload(req) : null;
  const row = await db.room(match[1]);
  if (!row) fail(404, 'This room was not found.');
  const room = decodeRoom(row);
  updateOrder(room);
  const accountMember = room.members.find(person => person.userId === user.id);
  const legacyMember = room.members.find(person => !person.userId && person.token === token);
  if (!accountMember && legacyMember) {
    legacyMember.userId = user.id;
    await save(room);
  }
  const activeMember = accountMember || legacyMember;
  if (req.method === 'GET') {
    if (url.searchParams.has('trust')) return { trust: await roomTrust(room, activeMember) };
    const view = memberView(room, activeMember?.token);
    const version = digest(JSON.stringify(view));
    return url.searchParams.get('version') === version ? { version } : { room: view, version };
  }
  if (!data) fail(405, 'Method not allowed.');
  if (room.created <= Date.now() - day && room.stage !== 'placed' && data.action !== 'rate-host' && data.action !== 'item-image') fail(409, 'This pilot room is closed.');
  let member = activeMember;
  if (data.action === 'join') {
    if (!member) {
      if (!roomAcceptsBuyers(room)) fail(409, 'This room is closed to new buyers.');
      checkCapacity(room.members, 20);
      const name = user.name;
      member = { id: randomUUID(), token: randomUUID(), name, userId: user.id };
      room.members.push(member);
      await save(room);
    }
    return { room: memberView(room, member.token), token: member.token };
  }
  if (!member) fail(403, 'Join the room first.');
  if (data.action === 'item-image') {
    const item = room.items.find(entry => entry.id === data.item && (member.id === room.hostId || entry.buyer === member.id));
    if (!item?.image) fail(404, 'Screenshot not found.');
    return { image: item.image };
  }
  if (data.action === 'gateway-start' || data.action === 'gateway-check') {
    if (!razorpay) fail(409, 'Razorpay Test Mode is disabled.');
    const operation = room.id + ':' + member.id;
    if (checkoutInFlight.has(operation)) fail(409, 'Checkout is already being updated. Retry in a moment.');
    checkoutInFlight.add(operation);
    try {
      if (data.action === 'gateway-check' && room.payments.some(payment => payment.buyer === member.id)) return { room: memberView(room, member.token) };
      const amount = checkoutAmount(room, member);
      const reload = async () => decodeRoom(await db.room(room.id));
      let orderId = room.gatewayOrders?.[member.id];
      if (data.action === 'gateway-start') {
        if (amount !== data.amount) fail(409, 'Review the latest total before paying.');
        if (!orderId) {
          orderId = await razorpay.order(amount, member.id);
          const latest = await reload();
          updateOrder(latest);
          checkoutAmount(latest, member);
          (latest.gatewayOrders ??= {})[member.id] = orderId;
          await save(latest);
        }
        return { checkout: { key: razorpay.key, order_id: orderId, amount, currency: 'INR' } };
      }
      if (!orderId) fail(409, 'Start checkout first.');
      const paymentId = await razorpay.captured(orderId, amount, data.callback);
      if (!paymentId) fail(409, 'No captured test payment yet. Check again shortly.');
      const latest = await reload();
      orderAction(latest, member, { action: 'pay', amount });
      latest.payments.at(-1).testPaymentId = paymentId;
      await save(latest);
      return { room: memberView(latest, member.token) };
    } finally { checkoutInFlight.delete(operation); }
  }
  if (data.action === 'pay' && (razorpay || room.gatewayOrders?.[member.id])) fail(409, 'Use the Razorpay test checkout.');
  if (data.action === 'message') {
    if (roomClosed(room)) fail(409, 'This room is closed.');
    checkCapacity(room.messages, 300);
    room.messages.push({ id: randomUUID(), name: member.name, text: required(data.text, 500, 'Message') });
  } else if (data.action === 'item') {
    if (member.id === room.hostId) fail(403, 'The host can confirm buyer requests.');
    if (room.gatewayOrders?.[member.id] || checkoutInFlight.has(room.id + ':' + member.id)) fail(409, 'This cart has an active checkout.');
    mayEditCart(room, member.id);
    checkCapacity(room.items, 100);
    const link = data.link ? required(data.link, 1000, 'Product link') : '';
    if (link) {
      try { if (!['https:', 'http:'].includes(new URL(link).protocol)) throw new Error(); }
      catch { fail(400, 'Enter a valid product link beginning with https:// or http://.'); }
    }
    const image = data.image || '';
    if (image && !validProofImage(image)) fail(400, 'Upload a valid PNG, JPEG, or WebP image up to 1 MB.');
    if (!link && !image) fail(400, 'Add a product link or a screenshot.');
    const quantity = Number(data.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail(400, 'Quantity must be between 1 and 20.');
    room.items.push({ id: randomUUID(), name: required(data.name || (image ? 'Items in screenshot' : ''), 80, 'Item name'), link, image, quantity,
      buyer: member.id, buyerName: member.name, status: 'Requested' });
  } else if (data.action === 'quote' || data.action === 'accept') {
    const item = room.items.find(entry => entry.id === data.item);
    if (!item) fail(404, 'Item not found.');
    mayEditCart(room, item.buyer);
    if (data.action === 'quote') {
      if (member.id !== room.hostId) fail(403, 'Only the host can quote an amount.');
      if (item.status === 'Agreed') fail(409, 'This item already has an agreed price.');
      if (!/^\d{1,5}(\.\d{1,2})?$/.test(String(data.amount))) fail(400, 'Enter an amount in rupees with up to two decimal places.');
      item.paise = Math.round(Number(data.amount) * 100);
      item.quote = randomUUID();
      item.status = 'Quoted';
    } else {
      if (item.buyer !== member.id) fail(403, 'Only the buyer can accept the quote.');
      if (item.status !== 'Quoted' || data.quote !== item.quote) fail(409, 'The quote changed. Review the latest amount.');
      item.status = 'Agreed';
    }
  } else {
    const error = orderAction(room, member, data);
    if (error) { await save(room); fail(409, error); }
  }
  await save(room);
  return { room: memberView(room, member.token) };
}

function apiUrl(input) {
  const url = new URL(input, 'http://localhost');
  if (url.pathname !== '/api/gateway') return url;
  const route = url.searchParams.get('route');
  if (route && /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i.test(route)) {
    url.pathname = '/api/' + route;
    url.searchParams.delete('route');
  }
  return url;
}

export const app = express();
app.disable('x-powered-by');

const gatewayPolicy = razorpay ? "; script-src 'self' https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com https://checkout.razorpay.com" : '';
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" + gatewayPolicy);
  next();
});

app.use('/api', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await api(req, apiUrl(req.originalUrl)));
});
if (!process.env.VERCEL) {
  app.use(express.static(fileURLToPath(new URL('../frontend/dist/', import.meta.url)), {
    setHeaders(res, path) {
      if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    }
  }));
}
app.use((req, res) => res.status(404).json({ error: 'Page not found.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (!error.status) console.error(error);
  res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong on the server.' });
});

export const server = createServer(app);
const publish = attachRealtime(server, {
  watch: db.watchRealtime,
  async create(session, data) {
    const user = await db.session(digest(session), Date.now());
    if (!user) fail(401, 'Sign in to continue.');
    return createRoom(user, data);
  },
  async authorize(session, roomId) {
    if (typeof session !== 'string' || !/^[a-f0-9]{64}$/.test(session)) return false;
    if (roomId !== undefined && (typeof roomId !== 'string' || !/^[a-f\d-]{36}$/.test(roomId))) return false;
    const user = await db.session(digest(session), Date.now());
    if (!user) return false;
    if (!roomId) return true;
    const row = await db.room(roomId);
    return Boolean(row && decodeRoom(row).members.some(member => member.userId === user.id));
  }
});

export function startServer() {
  const shareOnNetwork = process.argv.includes('--lan');
  server.listen(Number(process.env.PORT || 3080), process.env.HOST || (shareOnNetwork ? '0.0.0.0' : '127.0.0.1'), () => {
  const port = server.address().port;
  console.log('Open on this PC: http://127.0.0.1:' + port + '/');
  if (shareOnNetwork && server.address().address === '0.0.0.0') {
    for (const address of Object.values(networkInterfaces()).flat()) {
      if (address.family === 'IPv4' && !address.internal) console.log('Same Wi-Fi: http://' + address.address + ':' + port + '/');
    }
  }
  });
}

if (import.meta.main) startServer();
