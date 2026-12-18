export default function Discovery() {
  return (
    <section id="discovery">
        <div className="hero"><h1>Who’s ordering nearby?</h1><p>Find a group order in your area, or start one and invite your friends.</p>
          <form id="area-form"><label htmlFor="area">Your area</label><div className="row"><input id="area" name="area" placeholder="e.g. Maple Residency" maxLength="60" required={true} /><button>Show nearby</button><button type="button" className="secondary" id="locate">Use my location</button></div></form>
        </div>
        <section id="nearby" hidden={true}>
          <div className="bar"><div><h2>Nearby in <span id="area-name"></span></h2><p>Listings appear on an approximate map or under the area name.</p></div><div className="row"><button id="start">Start an order</button><button className="red" id="request">Ask for a host</button></div></div>
          <div className="layout"><section className="panel map-panel"><h3>Nearby map</h3><div id="map" aria-label="Nearby streets and order locations"></div><div className="row" id="map-controls" hidden={true}><button type="button" id="zoom-out" aria-label="Zoom out">−</button><button type="button" id="zoom-in" aria-label="Zoom in">+</button><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></div><p id="map-note"></p></section><section className="panel"><h3>Orders and requests</h3><p id="nearby-live" role="status"></p><div id="list"></div></section></div>
        </section>
      </section>
  );
}
