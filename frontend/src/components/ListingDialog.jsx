export default function ListingDialog() {
  return (<>
<dialog id="editor" aria-labelledby="editor-title"><form id="listing-form" className="stack">
  <b className="tag">Local orders</b><h2 id="editor-title"></h2>
  <label>Store <select name="store"><option>Instamart</option><option>Blinkit</option><option>Zepto</option><option>Other</option></select></label>
  <div className="stores" aria-label="Store options"></div><div id="host-fields" className="stack">
    <label>Pickup point <input name="pickup" maxLength="90" placeholder="e.g. Main gate" /></label>
    <label>Time to place order<select name="orderMinutes" defaultValue="30"><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="20">20 minutes</option><option value="30">30 minutes</option></select></label>
    <small>Includes time to post proof. Start the pickup timer when groceries arrive.</small>
    <input name="listed" type="checkbox" hidden={true} />
<fieldset className="visibility"><legend>Room visibility</legend><div className="tabs"><button type="button" id="public-room">Public</button><button type="button" id="private-room">Invite-only</button></div></fieldset>
  </div>
  <p id="editor-notice" role="status"></p>
  <div className="row"><button type="button" className="secondary" id="cancel">Cancel</button><button id="publish">Create room</button></div>
</form></dialog>
<div id="cart-thumb" hidden={true}>
  <span className="cart-thumb" aria-hidden="true">
    <svg viewBox="0 0 56 56" fill="none" stroke="#24123b" strokeWidth="2.3" strokeLinejoin="round">
      <path fill="#d2fb50" d="M17 29Q2 7 18 13Q20 1 26 12L30 29Z" />
      <path fill="#ffd457" d="M30 32L37 9Q43 1 47 10L40 34Z" />
      <path d="M36 14l5 2m-7 4 5 2M17 16l6 13" />
      <circle cx="29" cy="21" r="7" fill="#ff659e" />
      <path d="M10 23h36l-4 25H14Z" fill="#fff8ec" />
      <path d="M21 29a7 7 0 0 0 14 0" strokeLinecap="round" />
    </svg>
  </span>
</div>
  </>);
}
