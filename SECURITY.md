# Security

clink shows live video from people's homes, so security reports are taken seriously.

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Use
[**Report a vulnerability**](https://github.com/austin0/clink/security/advisories/new) on this
repository's Security tab.

Include what you found, how to reproduce it, and what an attacker could do with it. You should get a
reply within a week.

## Scope

clink is self-hosted, so each deployment is run by whoever deployed it. Report problems in the code
here. Problems with one particular deployment belong with its operator.

Only the latest commit on `main` is supported.

## How a deployment is protected

- **Nothing is reachable without a passkey session.** Every `/api/*` route, including the live-view
  WebSocket, camera thumbnails and Blink account linking, checks a session cookie against a stored,
  unexpired session before anything reaches the bridge. The dashboard's static files are public; they
  contain no data.
- **Claiming a new deployment needs `SETUP_CODE`.** The first passkey can only be registered with the
  setup code (at least 16 characters, compared in constant time, 10 wrong attempts per hour across all
  clients). Without a setup code, nobody can claim it. Once a passkey exists the setup code is no longer
  accepted, and further passkeys can only be added while signed in.
- **Recovery needs the Cloudflare account.** Setting the `RESET_PASSKEYS` secret to a new value wipes
  all passkeys and sessions, so `SETUP_CODE` works again.
- **Cross-site requests are refused.** Session cookies are `__Host-`, `Secure`, `HttpOnly` and
  `SameSite=Strict`, and any state-changing request or WebSocket upgrade must carry this site's own
  `Origin`.
- **The bridge answers only the Worker.** The container has no public address. Each start gets a new
  random key, and the bridge refuses every request without it. Viewer cookies are stripped before
  requests reach it.
- **No Blink password is stored.** It is passed to Blink once to sign in; only Blink's refresh token is
  kept, in the Durable Object's storage.
- The dashboard is served with a strict Content Security Policy (`script-src 'self'`, no framing).

You can add Cloudflare Access in front of a deployment as a second, independent lock.
