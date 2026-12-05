# Self-hosting clink

## What you need

- A Cloudflare account on the **Workers Paid** plan. Containers are not available on the free plan.
- A Blink account.
- A device with a passkey: a phone, a laptop with Touch ID or Windows Hello, or a security key.

## Deploy

### With the button

Press **Deploy to Cloudflare** in the README. Cloudflare copies this repository to your GitHub or
GitLab account, builds the dashboard and the bridge image, and deploys the Worker.

It asks for **`SETUP_CODE`**. This one-time code lets you register the first passkey. Anyone who has it
can claim an empty deployment, so make it long and random (at least 16 characters) and keep it to
yourself:

```sh
openssl rand -base64 24
```

The first deploy can take a few minutes while the container image is provisioned.

### From the command line

```sh
git clone https://github.com/austin0/clink && cd clink
npm install
npx wrangler secret put SETUP_CODE
npm run build
npx wrangler deploy        # needs Docker running, to build the bridge image
```

### Check it answers

```sh
curl https://clink.<your-subdomain>.workers.dev/auth/state
# {"ok":true,"signedIn":false,"hasPasskeys":false,"setupConfigured":true}
```

`setupConfigured: false` means the `SETUP_CODE` secret is missing or shorter than 16 characters.

## First visit

1. Open the Worker's URL (`https://clink.<your-subdomain>.workers.dev`, or your own domain).
2. Enter the setup code and create a passkey. From now on only passkeys can sign in, and the setup
   code no longer works.
3. Link Blink: your Blink email and password, then the verification code Blink sends. The password is
   passed to Blink once and never stored.
4. In **Settings → Passkeys**, add a passkey on every other device you watch from, so losing one
   device doesn't lock you out.

## Your own domain

In the Cloudflare dashboard: **Workers & Pages → clink → Settings → Domains & Routes → Add → Custom
domain**. The domain must be a zone on your account.

Passkeys belong to a hostname. A passkey made on `clink.example.workers.dev` won't work on
`cameras.example.com`, so register a passkey again after moving (sign in on the old address, add the
new one, or use recovery below).

## Cloudflare Access (optional)

clink protects itself, but you can add Cloudflare Access as a second, independent lock: **Workers &
Pages → clink → Settings → Domains & Routes**, and enable Access for the Worker, or create a
self-hosted Access application for your custom domain in Zero Trust. If you use a custom domain,
consider turning off the `workers.dev` route so there is only one way in.

## Settings

Set these in `wrangler.jsonc` (`vars`) or in the dashboard:

| Variable | Default | Meaning |
|---|---|---|
| `INSTANCE_TYPE` | `basic` | Bridge size: `basic` (¼ vCPU, 1 GiB) or `lite` (1/16 vCPU, 256 MiB). |
| `IDLE_MINUTES` | `3` | How long the bridge stays awake after the last request or live view. |

Secrets:

| Secret | Required | Meaning |
|---|---|---|
| `SETUP_CODE` | Yes, to claim | Registers the first passkey. Ignored once a passkey exists. |
| `RESET_PASSKEYS` | No | Recovery: set to a new value to wipe all passkeys and sessions. |

## Recovery

Lost every passkey? Anyone with access to the Cloudflare account can reset them:

```sh
npx wrangler secret put RESET_PASSKEYS    # any new value, e.g. today's date
```

On the next request, clink deletes every passkey and session. Open the site, enter `SETUP_CODE`
(change it first with `wrangler secret put SETUP_CODE` if you've forgotten it) and register a new
passkey. Your Blink link is kept.

## Choosing a bridge size

**Settings → Bridge** lets you switch the size for your browser and records, for each size, how long
the bridge takes to wake, how long Blink takes to be ready, how long until the first video frame, and
the CPU and memory used while streaming. To measure a cold start, press **Put to sleep**, then open a
camera.

## Updating and automatic deploys

If you used the button, Cloudflare redeploys on every push to your copy of the repository. To pick
up a new version, pull this repository's `main` into your copy and push. The bridge image is rebuilt
when `container/` changes; a running bridge picks up the new image the next time it wakes.

If you deployed from the command line:

```sh
git pull
npm install
npm run build
npx wrangler deploy
```

To make a command-line install deploy on push as well, open the Worker in the Cloudflare dashboard,
go to **Settings → Builds → Connect**, choose your repository, and set the build command to
`npm run build` and the deploy command to `npx wrangler deploy`.

The GitHub Actions workflow in `.github/workflows/ci.yml` only typechecks, tests and builds. It does
not deploy.

## Things to know before you rely on it

- **Blink has no public API.** clink uses the same unofficial API as the Blink app, through
  [blinkpy](https://github.com/fronzbot/blinkpy). Blink can change it at any time, and using it may
  not be allowed by Blink's terms. Don't rely on clink as your only way to see your cameras.
- **Blink sees Cloudflare, not your home.** Sign-in and live view come from Cloudflare's network, so
  Blink may ask for a verification code more often, or refuse requests from data-centre addresses.
- **Five-minute live views.** Blink ends every live view after about five minutes. clink starts a new
  one, with a short gap.
- **Each live view wakes the camera.** On battery cameras that costs battery, as it does in the Blink
  app.
- **One owner per deployment.** There are no user accounts: whoever holds a registered passkey sees
  every camera. Add passkeys only for devices you trust.
- **The Blink token is stored in your Cloudflare account,** in the Durable Object's storage. Anyone
  with access to the account can read it.
- **Workers Paid is required** for Containers. See [What it costs](../README.md#what-it-costs).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "Finish setting up" instead of the setup form | `SETUP_CODE` is missing or shorter than 16 characters. Set it and reload. |
| "Too many wrong setup codes" | 10 wrong codes in the last hour. Wait an hour. |
| The passkey prompt never appears | Passkeys need HTTPS and a real hostname. `localhost` works for development; IP addresses don't. |
| Signed out after moving to a custom domain | Passkeys belong to one hostname. Register one on the new domain (see [Your own domain](#your-own-domain)). |
| "Blink is not linked" after it worked before | Blink revoked the token, or it couldn't be refreshed. Link Blink again. |
| Blink keeps asking for a verification code, or refuses sign-in | Blink is challenging Cloudflare's addresses. Unlink, then link again with "Already have a Blink token?" using a session made elsewhere (for example by blinkpy at home). |
| Live view stays on "Waking the bridge" | First start after a deploy can take a few minutes while the image is provisioned. The bridge's own logs are under **Workers & Pages → Containers** in the dashboard. |
| Live view starts then shows "The browser rejected the video" | The browser can't play the camera's codec. Try a current Chrome, Edge, Firefox or Safari. |
| Deploy fails with "The Docker CLI is needed" | Command-line deploys build the bridge image locally. Start Docker, or deploy with the button (Cloudflare builds it). |

`npx wrangler tail` streams the Worker's live logs. The bridge's logs (Blink sign-in, live view,
ffmpeg) are under **Workers & Pages → Containers → clink-bridge** in the Cloudflare dashboard.

## Local development

```sh
npm install && npm --prefix web install
cp .dev.vars.example .dev.vars
npm run dev            # wrangler dev; the bridge needs Docker
npm run web:dev        # Vite dev server on :5173, proxied to :8787
```

Without Docker, `npx wrangler dev --enable-containers=false` still runs sign-in and the dashboard.
