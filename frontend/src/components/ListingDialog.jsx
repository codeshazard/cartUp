export default function ListingDialog() {
  return (
    <dialog id="editor"><form id="listing-form" className="stack">
      <h2 id="editor-title"></h2>
      <label>Store <select name="store"><option>Instamart</option><option>Blinkit</option><option>Zepto</option><option>Other</option></select></label>
      <div id="host-fields" className="stack">
        <label>Pickup point <input name="pickup" maxLength="90" placeholder="e.g. Main gate" /></label>
        <label>Pickup time <input name="time" maxLength="60" placeholder="e.g. Today, 9:00–9:20 pm" /></label>
        <label>Pickup window ends <input name="pickupEnds" type="datetime-local" /><small>Choose the last pickup time within the next 24 hours.</small></label>
        <label className="check"><input name="listed" type="checkbox" /> Show this order in nearby discovery</label>
      </div>
      <p id="editor-notice" role="status"></p>
      <div className="row"><button type="button" className="secondary" id="cancel">Cancel</button><button id="publish">Create room</button></div>
    </form></dialog>
  );
}
