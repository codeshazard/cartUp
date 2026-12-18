export function subscribeLive(room, refresh) {
  let ready = false;
  let backoff = 1000;
  let stopped = false;
  let socket;
  let retry;
  let pending;

  function connect() {
    const session = localStorage.getItem('commoncart-session');
    if (stopped || !session) return;
    const url = new URL('/api/live', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(url);
    socket.onopen = () => socket.send(JSON.stringify({ session, room }));
    socket.onmessage = event => {
      if (event.data === 'ready') {
        ready = true;
        backoff = 1000;
      } else if (event.data === 'changed' && !document.hidden) {
        refresh();
      } else if (pending && event.data.startsWith('{')) {
        const response = JSON.parse(event.data);
        if (response.requestId !== pending.id) return;
        const { finish } = pending;
        if (response.error) finish(undefined, new Error(response.error));
        else finish(response.result);
      }
    };
    socket.onclose = event => {
      ready = false;
      pending?.finish(null);
      if (stopped) return;
      if (!document.hidden) refresh();
      if (event.code === 1008) return;
      retry = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 30000);
    };
  }

  connect();
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    stopped = true;
    clearTimeout(retry);
    socket?.close();
  }, { once: true });
  return {
    isReady: () => ready,
    createRoom(data) {
      if (!ready || socket?.readyState !== WebSocket.OPEN || pending) return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => pending?.finish(null), 4000);
        function finish(result, error) {
          clearTimeout(timeout);
          pending = undefined;
          if (error) reject(error);
          else resolve(result);
        }
        pending = { id: data.requestId, finish };
        try { socket.send(JSON.stringify({ action: 'create-room', data })); }
        catch { finish(null); }
      });
    }
  };
}
