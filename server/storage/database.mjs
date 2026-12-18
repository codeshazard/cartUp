import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const schema = [
  'CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS support_admin (slot INTEGER PRIMARY KEY CHECK(slot=1), user_id TEXT NOT NULL)'
];

export async function connectDatabase() {
  if (process.env.MONGODB_URI) return connectMongo();
  if (process.env.VERCEL) throw new Error('MONGODB_URI is required on Vercel.');
  const local = new DatabaseSync(process.env.COMMONCART_DB || fileURLToPath(new URL('../../commoncart.sqlite', import.meta.url)));
  local.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL');
  for (const statement of schema) local.exec(statement);
  const get = (sql, ...args) => local.prepare(sql).get(...args);
  const run = (sql, ...args) => local.prepare(sql).run(...args);
  return {
    local,
    user: email => get('SELECT users.*, EXISTS (SELECT 1 FROM support_admin WHERE user_id=users.id) AS isAdmin FROM users WHERE email=?', email),
    addUser: ({ id, email, name, salt, hash }) =>
      Boolean(run('INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?, ?)', id, email, name, salt, hash).changes),
    session: (token, now) => get('SELECT users.id, users.name, EXISTS (SELECT 1 FROM support_admin WHERE user_id=users.id) AS isAdmin FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?', token, now),
    addSession(token, id, expires, now) {
      run('DELETE FROM sessions WHERE expires<=?', now);
      run('INSERT INTO sessions VALUES (?, ?, ?)', token, id, expires);
    },
    removeSession: token => run('DELETE FROM sessions WHERE token=?', token),
    room: id => get('SELECT body FROM rooms WHERE id=?', id),
    rooms: () => local.prepare('SELECT body FROM rooms ORDER BY rowid DESC').all(),
    nearbyRooms: (now, placementWindow) => local.prepare(`
      SELECT json_remove(body, '$.items', '$.messages', '$.proof', '$.members', '$.payments') AS body
      FROM rooms WHERE json_extract(body, '$.created') > ? AND json_extract(body, '$.listed') = 1
      AND json_extract(body, '$.stage') = 'open' AND json_extract(body, '$.pickupEnds') > ?
      ORDER BY rowid DESC`).all(now - placementWindow, now),
    trustRooms: ids => local.prepare(`SELECT json_remove(body, '$.items', '$.messages', '$.proof') AS body FROM rooms
      WHERE json_extract(body, '$.deadline') IS NOT NULL AND EXISTS (
        SELECT 1 FROM json_each(body, '$.members') WHERE json_extract(value, '$.userId') IN (SELECT value FROM json_each(?))
      )`).all(JSON.stringify(ids)),
    saveRoom(room, previous) {
      const body = JSON.stringify(room);
      if (!previous) run('INSERT INTO rooms(id, body) VALUES (?, ?)', room.id, body);
      else if (!run('UPDATE rooms SET body=? WHERE id=? AND body=?', body, room.id, previous).changes) return null;
      return body;
    },
    nearbyRequests: (createdAfter, seenAfter) => local.prepare(`
      SELECT body FROM requests WHERE json_extract(body, '$.created') > ?
      AND json_extract(body, '$.lastSeen') > ? ORDER BY rowid DESC`).all(createdAfter, seenAfter),
    addRequest: entry => run('INSERT INTO requests VALUES (?, ?)', entry.id, JSON.stringify(entry)),
    refreshRequests: (owner, now, cutoff) => run(
      "UPDATE requests SET body=json_set(body, '$.lastSeen', ?) WHERE json_extract(body, '$.owner')=? AND json_extract(body, '$.lastSeen')>? AND json_extract(body, '$.lastSeen')<?",
      now, owner, cutoff, now
    ),
    withdrawRequest(id, owner) {
      const row = get('SELECT body FROM requests WHERE id=?', id);
      return row && JSON.parse(row.body).owner === owner && Boolean(run('DELETE FROM requests WHERE id=?', id).changes);
    }
  };
}

async function connectMongo() {
  const { MongoClient, MongoServerError } = await import('mongodb');
  const uri = process.env.MONGODB_URI;
  if (/<(?:db[_-])?password>|%3c(?:db[_-])?password%3e/i.test(uri)) {
    throw new Error('MONGODB_URI still contains the password placeholder. Enter the Atlas database password using start-atlas.ps1.');
  }
  const preferIpv4 = process.env.MONGODB_IPV4 === undefined
    ? /^mongodb\+srv:\/\/[^/?#]*@[^/?#]+\.mongodb\.net(?:[/?#]|$)/i.test(uri)
    : process.env.MONGODB_IPV4 === '1';
  const client = new MongoClient(uri, {
    maxPoolSize: 10, serverSelectionTimeoutMS: 8000,
    ...(preferIpv4 ? { family: 4 } : {})
  });
  try {
    await client.connect();
  } catch (error) {
    await client.close();
    if (error instanceof MongoServerError && (error.code === 18 || /authentication failed/i.test(error.message))) {
      throw new Error('Atlas rejected the database username or password. Verify the database user in Atlas and retry.', { cause: error });
    }
    throw error;
  }
  const db = client.db(process.env.MONGODB_DATABASE || 'commoncart');
  const users = db.collection('users');
  const sessions = db.collection('sessions');
  const rooms = db.collection('rooms');
  const requests = db.collection('requests');
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    rooms.createIndex({ 'body.created': -1 }),
    rooms.createIndex({ 'body.members.userId': 1 }),
    requests.createIndex({ 'body.created': -1 }),
    requests.createIndex({ 'body.owner': 1, 'body.lastSeen': -1 })
  ]);
  async function addUser({ id, ...account }) {
    try { await users.insertOne({ _id: id, ...account }); return true; }
    catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }
  return {
    async user(email) {
      const account = await users.findOne({ email });
      return account && { ...account, id: account._id };
    },
    addUser,
    admin: () => users.findOne({ _id: 'commoncart-support-admin', isAdmin: true }),
    async provisionAdmin(account) { await addUser({ ...account, id: 'commoncart-support-admin', isAdmin: true }); },
    async session(token, now) {
      const account = await sessions.aggregate([
        { $match: { _id: token, expires: { $gt: new Date(now) } } },
        { $lookup: {
          from: users.collectionName, localField: 'userId', foreignField: '_id',
          pipeline: [{ $project: { name: 1, isAdmin: 1 } }], as: 'account'
        } },
        { $unwind: '$account' },
        { $replaceWith: '$account' }
      ]).next();
      return account && { id: account._id, name: account.name, isAdmin: account.isAdmin ? 1 : 0 };
    },
    addSession: (token, id, expires) => sessions.insertOne({ _id: token, userId: id, expires: new Date(expires) }),
    removeSession: token => sessions.deleteOne({ _id: token }),
    room: id => rooms.findOne({ _id: id }),
    rooms: () => rooms.find().sort({ 'body.created': -1 }).toArray(),
    watchRealtime(publish, unavailable) {
      const stream = db.watch([{ $match: {
        $or: [
          { 'ns.coll': rooms.collectionName, operationType: { $in: ['insert', 'update', 'replace'] } },
          { 'ns.coll': requests.collectionName, operationType: { $in: ['insert', 'delete'] } }
        ]
      } }]);
      stream.on('change', change => {
        if (change.ns.coll === requests.collectionName || change.operationType === 'insert') publish('discovery');
        if (change.ns.coll === rooms.collectionName) publish(String(change.documentKey._id));
      });
      stream.on('error', unavailable);
      let stopped = false;
      stream.on('close', () => { if (!stopped) unavailable(); });
      return () => {
        stopped = true;
        stream.close().catch(() => {});
      };
    },
    nearbyRooms: (now, placementWindow) => rooms.find({
      'body.created': { $gt: now - placementWindow },
      'body.listed': true, 'body.stage': 'open', 'body.pickupEnds': { $gt: now }
    }, { projection: {
      'body.id': 1, 'body.store': 1, 'body.area': 1, 'body.point': 1, 'body.pickup': 1,
      'body.time': 1, 'body.host': 1, 'body.created': 1, 'body.listed': 1, 'body.stage': 1, 'body.pickupEnds': 1
    } }).sort({ 'body.created': -1 }).toArray(),
    trustRooms: ids => rooms.find({ 'body.members.userId': { $in: ids }, 'body.deadline': { $exists: true } }, { projection: {
      'body.stage': 1, 'body.deadline': 1, 'body.hostId': 1, 'body.members.id': 1, 'body.members.userId': 1,
      'body.payments.buyer': 1, 'body.payments.handoffAt': 1, 'body.payments.report.status': 1, 'body.hostRatings': 1
    } }).toArray(),
    async saveRoom(room, previous) {
      const revision = randomUUID();
      if (Buffer.byteLength(JSON.stringify(room)) > 3500000) {
        throw Object.assign(new Error('This room has reached its storage limit. Use smaller screenshots or start a new room.'), { status: 409 });
      }
      if (!previous) await rooms.insertOne({ _id: room.id, body: room, revision });
      else if (!(await rooms.updateOne({ _id: room.id, revision: previous }, { $set: { body: room, revision } })).matchedCount) return null;
      return revision;
    },
    nearbyRequests: (createdAfter, seenAfter) => requests.find({
      'body.created': { $gt: createdAfter }, 'body.lastSeen': { $gt: seenAfter }
    }).sort({ 'body.created': -1 }).toArray(),
    addRequest: entry => requests.insertOne({ _id: entry.id, body: entry }),
    refreshRequests: (owner, now, cutoff) => requests.updateMany(
      { 'body.owner': owner, 'body.lastSeen': { $gt: cutoff } }, { $max: { 'body.lastSeen': now } }
    ),
    withdrawRequest: async (id, owner) => Boolean((await requests.deleteOne({ _id: id, 'body.owner': owner })).deletedCount)
  };
}
