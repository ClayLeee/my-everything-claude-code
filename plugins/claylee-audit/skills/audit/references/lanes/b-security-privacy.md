# Lane B — security and privacy

Lane id `b-security-privacy`, finding ids `B-<n>`.

## High-risk patterns

| Pattern | What to check |
|---|---|
| `dangerouslySetInnerHTML` / `v-html` / `innerHTML` / `outerHTML` / `insertAdjacentHTML` | Is the content sanitised (DOMPurify or equivalent) every time it can carry user or server text? |
| `document.write`, `eval(`, `new Function(`, `setTimeout("…")` | Code injection |
| `href={…}` / `:href` / `window.open(` / `location.href =` / `location.assign(` with data from a user, the URL or the server | `javascript:` and `data:` URLs, open redirects (a `redirect`/`returnUrl`/`next` query parameter followed without checking the origin) |
| `postMessage` / `addEventListener("message"` | Origin checked on receipt, target origin not `*` on send |
| `<iframe` | `sandbox`, and whether the page can itself be framed (clickjacking) |
| `target="_blank"` | `rel="noopener"` on links to other origins |

## Authentication and sessions

- Tokens in `localStorage`/`sessionStorage` where XSS can read them; tokens in URLs, logs or analytics events.
- Route guards: every protected route guarded in the router, not only by hiding a menu item; a role check done in the UI only, with the API call still made; a guard that trusts a role read from storage the user can edit.
- Logout: tokens, query caches and stores cleared; a second tab still logged in.
- Refresh/expiry: a request retried with an expired token in a loop; a refresh failure that leaves the user half signed in.

## Privacy

- Personal data (national ID, phone, address, bank account, birth date, email) sent to analytics, error reporting, console logs, URLs/query strings, or kept in `localStorage` after it is needed.
- Masking: a value masked on screen but present unmasked in the DOM, a tooltip, a download or a print view.
- Data of one user visible to another: list endpoints filtered only in the UI, IDs in URLs that can be changed to read someone else's record (note the client side of an IDOR: the UI fetches by an ID the user controls).
- Public pages that render free text users wrote (comments, profiles) without limits on links or length.

## Configuration and supply chain

- Secrets in client code or in `VITE_*`/`NEXT_PUBLIC_*`/`REACT_APP_*` variables (all public). A public base URL there is fine.
- Source maps enabled for production builds; debug flags left on.
- CDN scripts without SRI; third-party scripts loaded from user-controlled values.
- If `.audit-input/dependency-audit.json` exists, report its high and critical advisories that reach runtime code (not dev-only tooling).

## False positives to drop

Static, source-defined HTML in a raw-HTML sink; public configuration in a public variable; non-sensitive preferences in `localStorage`; credentials in test fixtures.

## Grep starting points

`dangerouslySetInnerHTML|v-html|innerHTML|eval\(|new Function|postMessage|window\.open|location\.(href|assign|replace)|localStorage|sessionStorage|redirect|returnUrl|console\.(log|info|debug)|VITE_|NEXT_PUBLIC_|REACT_APP_|sourcemap`
