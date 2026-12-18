import { Messages } from '../features/messages.jsx';

export default function Room() {
  return (
    <section id="room" hidden={true}>
        <div className="hero"><p id="room-type"></p><h1 id="room-title"></h1><p id="room-pickup"></p><div id="room-trust"></div><div id="share" hidden={true}><div className="row"><label htmlFor="invite">Invite link</label><input id="invite" readOnly={true} /><button className="secondary" id="copy">Copy link</button></div><p id="share-note" hidden={true}>For friends on the same Wi-Fi, open the network address printed by the server before copying your invite.</p></div></div>
        <form id="join" className="panel" hidden={true}><h2>Join this room</h2><button>Join order</button></form>
        <div className="layout" id="room-body" hidden={true}>
          <div id="room-switch" className="row" role="group" aria-label="Room view"><button type="button" id="chat-switch" aria-pressed="true" aria-controls="chat-panel">Chat</button><button type="button" id="cart-switch" aria-pressed="false" aria-controls="cart-panel">Cart</button></div>
          <section className="panel" id="chat-panel"><h2>Room chat</h2><p id="members"></p><Messages />
            <form id="message-form" className="row"><input name="text" aria-label="Message" placeholder="Message the room" maxLength="500" required={true} /><button>Send</button></form>
          </section>
          <section className="panel" id="cart-panel"><h2>Item requests</h2><div id="total" className="payment-summary"></div><section id="shopping-summary" className="payment-summary" hidden={true}></section><div id="items" tabIndex="0" role="region" aria-label="Cart items"></div>
            <form id="item-form" className="stack" hidden={true}><label>Item name or screenshot note <input name="name" maxLength="80" placeholder="e.g. Bread, or everything in the screenshot" /></label><label>Product link <input name="link" type="url" maxLength="1000" /></label><label>Screenshot <input name="photo" type="file" accept="image/png,image/jpeg,image/webp" /><small>Use a link or upload a screenshot of one or several items. Up to 1 MB.</small></label><label>Quantity for this request <input name="quantity" type="number" min="1" max="20" defaultValue="1" required={true} /></label><button>Send request</button></form>
          </section>
        </div>
        <section className="panel order-panel" id="order-flow" hidden={true}><h2>Checkout and pickup</h2>
          <p>Test mode. All payments, payouts and refunds are simulated.</p>
          <p id="order-status"></p><p id="clock"></p><div id="order-controls"></div>
        </section>
      </section>
  );
}
