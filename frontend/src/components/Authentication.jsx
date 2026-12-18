export default function Authentication() {
  return (<>
<main id="authentication" hidden={true}><section className="hero auth-panel">
  <div className="welcome"><svg aria-hidden="true" viewBox="0 0 240 220">
<g fill="#fff"><path id="star" d="M24 9Q25 26 41 27Q25 28 24 45Q23 28 7 27Q23 26 24 9" /><use href="#star" x="135" y="-5" /><use href="#star" x="182" y="116" /></g>
<g transform="rotate(-10 120 110)" fill="var(--lime)">
<path d="M49 106V54l12-18h35l9 18v52Z" /><path d="M49 54h56M80 106V54l12-18" stroke="var(--blue)" strokeWidth="4" fill="none" />
<path d="M133 111Q86 96 114 74Q97 32 126 32Q130 7 147 17Q167 23 152 54Q177 41 167 68Z" />
<path d="M130 99l11-62m-5 32 16-12m-18 25-13-15" stroke="var(--blue)" strokeWidth="4" fill="none" />
<g transform="rotate(31 190 74)"><rect x="170" y="22" width="36" height="104" rx="18" /><path d="M168 49l21-11m-21 33 21-11m-21 33 21-11" stroke="var(--blue)" strokeWidth="6" /></g>
<path d="M17 66h21l24 97h127M47 90h166l-23 53H57" stroke="white" strokeWidth="8" fill="none" />
<path d="M78 90l6 52m26-52 3 52m28-52-4 52m35-52-10 52M54 116h147" stroke="white" strokeWidth="5" />
<g fill="white"><circle cx="79" cy="185" r="13" /><circle cx="170" cy="185" r="13" /></g></g></svg><div><b>Hostel &amp; flat runs</b><h1>Split carts, skip fees.</h1><p>Join nearby Instamart, Blinkit &amp; Zepto orders in your hostel.</p></div></div>
<div className="tabs" aria-label="Account" role="group"><button id="signup">Sign up</button><button id="login">Log in</button></div>
  <form id="auth-form" className="stack">
    <label id="auth-name" hidden={true}>Display name <input name="name" placeholder="Your name" autoComplete="nickname" maxLength="28" /></label>
    <label><span id="auth-identifier">Email or username</span><input name="email" placeholder="you@example.com" type="text" autoComplete="username" autoCapitalize="none" required={true} maxLength="254" /></label>
    <label>Password <input name="password" placeholder="8+ characters" type="password" autoComplete="current-password" required={true} minLength="8" maxLength="128" /></label><button type="button" id="reveal">Show password</button>
    <button id="auth-submit">Sign in</button>
  </form>
  <p id="auth-error" role="status"></p>
</section>
</main>
  </>);
}
