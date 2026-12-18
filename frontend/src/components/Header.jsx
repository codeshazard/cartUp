export default function Header() {
  return (<>
<header><a id="back" href="./" aria-label="Back to discovery" hidden={true}>←</a><a href="./" className="brand">CartUp<svg width="26" height="22" viewBox="0 0 28 24" fill="none" aria-hidden="true">
          <path d="M2 3H6L9.5 16H22.5L25.5 7H8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" strokeLinejoin="miter"></path>
          <path d="M8.5 7H25.5L22.5 16H9.5L8.5 7Z" fill="#C4FF00" stroke="#242039" strokeWidth="2"></path>
          <circle cx="11" cy="20.5" r="2" fill="currentColor"></circle>
          <circle cx="21" cy="20.5" r="2" fill="currentColor"></circle>
        </svg></a>
<button id="invite-action" hidden={true} aria-label="Share room" title="Share room"><svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="6" cy="12" r="3" /><circle cx="18" cy="5" r="3" /><circle cx="18" cy="19" r="3" /><path d="M9 11l6-5M9 13l6 5" /></svg></button><button id="appearance" type="button" aria-label="Switch to light mode">
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
    <g className="sun"><circle cx="12" cy="12" r="5" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" /></g>
    <path className="moon" d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />
  </svg>
</button><div className="row" id="account-actions" hidden={true}><a className="navigation-button" href="./?profile=1" id="profile-link">Profile</a></div>
<svg className="manga-strip" viewBox="0 0 600 110" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="tone" width="5" height="5" patternunits="userSpaceOnUse" patterntransform="rotate(30)">
      <circle cx="2" cy="2" r="1.45" />
    </pattern>
    <clippath id="lid"><path d="M115 30 Q182 20 270 79 Q172 101 115 30" /></clippath>
    <g id="eye">
      <path fill="url(#tone)" d="M0 0H260L288 78 234 45 119 28 214 110H0Z" />
      <path d="M82 0L256 53 281 70 275 57 292 86Q225 45 82 0M136 5Q215 20 272 60Q200 21 136 5" />
      <path d="M91 15Q170 10 275 81L252 74Q150 36 112 42L123 37Z" />
      <g clip-path="url(#lid)">
        <path fill="white" d="M100 10H280V100H100Z" />
        <circle cx="207" cy="53" r="32" />
        <circle cx="207" cy="53" r="27" fill="#ee1738" />
        <path d="M174 28L240 53 232 63 229 57 221 68 220 61 203 77 200 63 192 69 191 56 178 58Z" />
        <ellipse cx="207" cy="51" rx="11" ry="21" />
        <path fill="#fff" d="M179 46L201 50 189 56Z" />
        <circle fill="white" cx="219" cy="67" r="3" />
      </g>
      <path d="M118 38Q169 103 263 79Q167 112 118 38M141 74L175 92 150 84M270 84L246 94 262 85M121 12Q206 19 267 71Q194 20 121 12" />
      <path fill="url(#tone)" d="M113 57L207 98 143 91 188 110H65Z" />
      <path d="M0 0H136L101 61 130 35 65 115H0ZM142 0L88 106 173 0ZM160 0L135 70 184 0ZM194 0L180 31 207 0Z" />
      <path fill="#fff" d="M0 18L113 23 0 26M0 35L91 37 0 44M0 78L148 60 0 84M0 92L129 68 0 95M0 100L77 87 0 106M0 10L65 15 0 13" />
      <path d="M0 50L158 48 0 56M0 92L167 65 0 95M0 110L158 77 42 110M108 110L186 89 119 110" />
    </g>
  </defs>
  <path fill="#faf7ee" d="M0 0H600V110H0Z" />
  <use href="#eye" /><use href="#eye" transform="translate(600 0) scale(-1 1)" />
  <path d="M211 0L259 47 238 6 289 65 277 18 309 92 305 25 320 44 318 19 332 63 354 8 351 39 390 0Z" />
  <path fill="white" d="M261 0L280 40 255 0M320 0L333 39 327 0" />
  <path d="M294 79L289 110 281 110M303 87L312 110 319 110M390 0L365 63 413 0" />
</svg></header>
  </>);
}
