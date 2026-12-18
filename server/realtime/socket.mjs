import { WebSocket, WebSocketServer } from 'ws';

export function attachRealtime(server, { authorize, watch, create }) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const subscribers = new Map();
  let stopWatching;

  function publish(channel) {
    for (const socket of subscribers.get(channel) || []) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096) socket.send('changed');
    }
  }

  server.on('upgrade', (request, connection, head) => {
    let sameOrigin = false;
    try { sameOrigin = new URL(request.headers.origin).host === request.headers.host; }
    catch { /* Browser connections supply an origin. */ }
    if (request.url?.split('?')[0] !== '/api/live' || !sameOrigin) {
      connection.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, connection, head, socket => sockets.emit('connection', socket));
  });

  sockets.on('connection', socket => {
    socket.on('error', () => {});
    const deadline = setTimeout(() => socket.close(1008, 'Authentication required'), 5000);
    let channel;
    socket.once('close', () => {
      clearTimeout(deadline);
      if (channel) {
        const group = subscribers.get(channel);
        group.delete(socket);
        if (!group.size) subscribers.delete(channel);
      }
      if (!subscribers.size && stopWatching) {
        stopWatching();
        stopWatching = undefined;
      }
    });
    socket.once('message', async raw => {
      try {
        const { session, room } = JSON.parse(raw.toString());
        const permitted = await authorize(session, room);
        if (!permitted) return socket.close(1008, 'Access denied');
        if (socket.readyState !== WebSocket.OPEN) return;
        clearTimeout(deadline);
        channel = room || 'discovery';
        if (!subscribers.has(channel)) subscribers.set(channel, new Set());
        subscribers.get(channel).add(socket);
        if (!stopWatching && watch) stopWatching = watch(publish, () => {
          for (const group of subscribers.values()) {
            for (const client of group) client.close(1011, 'Live updates unavailable');
          }
        });
        if (channel === 'discovery') {
          let creating = false;
          socket.on('message', async message => {
            let command;
            try { command = JSON.parse(message.toString()); } catch { return; }
            if (command?.action !== 'create-room' || !command.data?.requestId || creating) return;
            creating = true;
            const requestId = command.data.requestId;
            try {
              const result = await create(session, command.data);
              if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ requestId, result }));
            } catch (error) {
              if (!error.status) console.error(error);
              if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({
                requestId, error: error.status ? error.message : 'Could not create the room.'
              }));
            } finally { creating = false; }
          });
        }
        socket.send('ready');
        socket.send('changed');
      } catch {
        socket.close(1011, 'Live updates unavailable');
      }
    });
  });

  return publish;
}
