import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

let messages = [];
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMessages(next) {
  messages = next;
  for (const listener of listeners) listener();
}

export function Messages() {
  const items = useSyncExternalStore(subscribe, () => messages);
  const log = useRef(null);
  const followEnd = useRef(true);
  useLayoutEffect(() => {
    if (followEnd.current) log.current.scrollTop = log.current.scrollHeight;
  }, [items]);

  return (
    <div id="messages" ref={log} tabIndex={0} role="log" aria-label="Room chat" onScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
      followEnd.current = scrollHeight - scrollTop - clientHeight < 48;
    }}>
      {items.length ? items.map((message, index) =>
        <p className="entry" key={message.id || index}>{message.name} · {message.text}</p>
      ) : <p>No messages yet.</p>}
    </div>
  );
}
