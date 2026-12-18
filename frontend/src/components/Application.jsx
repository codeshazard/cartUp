import { Messages } from '../features/messages.jsx';

export default function Application() {
  return (<>
<main id="application" hidden={true}>
  <section id="profile" hidden={true}>
    <div className="hero">
      <h1 id="profile-name"></h1>
      <div className="row"><a className="navigation-button" id="support-link" href="./?support=1" hidden={true}>Support desk</a><button className="secondary" id="logout">Sign out</button></div>
    </div>
    <section id="my-orders">
      <h2>My orders</h2>
      <div id="active-orders"></div>
      <details id="past-orders" hidden={true}><summary>Order history</summary><div id="history-list"></div></details>
      <p id="orders-error" role="status">Loading orders…</p>
    </section>
  </section>
  <section id="discovery">
    <section className="panel" id="hosting-now" hidden={true}><h2>Your open orders</h2><div id="hosting-list"></div></section>
    <div className="hero">
      <form id="area-form"><label htmlFor="area">Your area</label><div className="row"><input id="area" name="area" placeholder="e.g. Maple Residency" maxLength="60" required={true} /><button>Show nearby</button><button type="button" className="secondary" id="locate">Use my location</button></div></form>
    </div>
    <section id="nearby" hidden={true}>
      <div className="tabs actions"><button id="start">＋ Start an order</button><button id="request">Ask for a host</button></div>
<div className="bar"><h2>Nearby orders</h2><span id="count"></span></div><span id="area-name" hidden={true}></span>
<div className="tabs"><button id="show-list" aria-pressed="true">List</button><button id="show-map" aria-pressed="false">Map</button></div>
      <div className="layout"><section className="panel map-panel" hidden={true}><h3>Nearby map</h3><div id="map" aria-label="Nearby streets and order locations"></div><div className="row" id="map-controls" hidden={true}><button type="button" id="zoom-out" aria-label="Zoom out">−</button><button type="button" id="zoom-in" aria-label="Zoom in">+</button><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></div><p id="map-note"></p></section><section id="list-panel"><p id="nearby-live" role="status"></p><div id="list"></div></section></div>
    </section>
  </section>
  <section id="room" hidden={true}>
    <div className="hero"><div className="bar"><h1 id="room-title"></h1><span id="timer"></span></div><p id="room-role"></p><p id="room-pickup"></p><p id="delivery-alert" role="status" hidden={true}></p><details id="room-info"><summary id="host-name">Room details</summary><p id="room-type"></p><div id="room-trust"></div><div id="share" hidden={true}><div className="row"><label htmlFor="invite">Invite link</label><input id="invite" readOnly={true} /><button className="secondary" id="copy">Copy link</button></div><p id="share-note" hidden={true}>For friends on the same Wi-Fi, open the network address printed by the server before copying your invite.</p></div></details></div>
    <form id="join" className="panel" hidden={true}><h2>Join this room</h2><button>Join order</button></form>
    <div className="layout" id="room-body" hidden={true}>
      <div id="room-switch" className="row" role="group" aria-label="Room view"><button type="button" id="chat-switch" aria-pressed="true" aria-controls="chat-panel">Chat</button><button type="button" id="cart-switch" aria-pressed="false" aria-controls="cart-panel">Cart</button><button type="button" id="track-switch" aria-pressed="false" aria-controls="order-flow" hidden={true}>Track order</button></div>
      <section className="panel" id="chat-panel"><h2>Room chat</h2><p id="members"></p><Messages />
        <form id="message-form" className="row"><input name="text" aria-label="Message" placeholder="Message the room" maxLength="500" required={true} /><button>Send</button></form>
      </section>
      <section className="panel" id="cart-panel"><div className="bar"><h2>My cart</h2><strong id="qty"></strong></div><details id="extra"><summary></summary></details><section id="shopping-summary" className="payment-summary" hidden={true}></section><div id="items" tabIndex="0" role="region" aria-label="Cart items"></div><div id="total" className="payment-summary" aria-live="polite"></div>
        <details id="add-request" open={true}><summary>Add more items</summary>
        <form id="item-form" className="stack" hidden={true}><label>Item name or screenshot note <input name="name" maxLength="80" placeholder="e.g. Bread, or everything in the screenshot" /></label><label>Product link <input name="link" type="url" maxLength="1000" /></label><label>Screenshot <input name="photo" type="file" accept="image/png,image/jpeg,image/webp" /><small>Use a link or upload a screenshot of one or several items. Up to 1 MB.</small></label><label>Quantity for this request <input name="quantity" type="number" min="1" max="20" defaultValue="1" required={true} /></label><button>Send request</button></form></details>
      </section>
    </div>
    <section className="panel order-panel" id="order-flow" hidden={true}><h2>Checkout and pickup</h2>
      <p>Test mode. All payments, payouts and refunds are simulated.</p>
      <p id="order-status" role="status"></p><p id="clock"></p><ol id="timeline" hidden={true}></ol><div id="order-controls"></div>
    </section>
  </section>
  <section id="support" hidden={true}>
    <div className="hero"><h1>Support desk</h1><p>Inspect active orders and review escalated reports.</p></div>
    <form className="panel row" id="support-form"><button>Refresh now</button><p id="support-live" role="status">Connecting…</p></form>
    <section className="panel support-section"><h2>Active rooms</h2><div id="admin-rooms"></div></section>
    <section id="admin-room-detail" className="panel support-section" hidden={true} aria-label="Room details"></section>
    <h2>Support cases</h2><div id="support-issues"></div><h2 className="support-section">Other escalated reports</h2>
    <div id="cases"></div>
  </section>
  <p id="notice" role="status"></p>
</main>
  </>);
}
