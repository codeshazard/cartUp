export default function Support() {
  return (
    <section id="support" hidden={true}>
        <div className="hero"><h1>Support desk</h1><p>Inspect active orders and review escalated reports.</p></div>
        <form className="panel row" id="support-form"><button>Refresh now</button><p id="support-live" role="status">Connecting…</p></form>
        <section className="panel support-section"><h2>Active rooms</h2><div id="admin-rooms"></div></section>
        <section id="admin-room-detail" className="panel support-section" hidden={true} aria-label="Room details"></section>
        <h2 className="support-section">Escalated reports</h2>
        <div id="cases"></div>
      </section>
  );
}
