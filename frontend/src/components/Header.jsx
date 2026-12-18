export default function Header({ account, onSignOut }) {
  return (
    <header>
      <a href="/" className="brand"><b aria-hidden="true">C</b>CartUp</a>
      {account && <div className="row" id="account-actions">
        {account.isAdmin && <a className="navigation-button" href="/?support=1">Support desk</a>}
        <button className="secondary" onClick={onSignOut}>Sign out</button>
      </div>}
    </header>
  );
}
