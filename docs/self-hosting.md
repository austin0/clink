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

## Local development

```sh
npm install && npm --prefix web install
cp .dev.vars.example .dev.vars
npm run dev            # wrangler dev; the bridge needs Docker
npm run web:dev        # Vite dev server on :5173, proxied to :8787
```

Without Docker, `npx wrangler dev --enable-containers=false` still runs sign-in and the dashboard.
