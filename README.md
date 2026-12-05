<h1 align="center">clink</h1>

<p align="center">
  <b>Your Blink cameras, live in the browser, self-hosted on Cloudflare.</b><br>
  Passkey sign-in, live view with sound, and a bridge that sleeps when nobody is watching.
</p>

<p align="center">
  <a href="docs/self-hosting.md">Self-hosting guide</a> ·
  <a href="#how-its-built">How it's built</a> ·
  <a href="#what-it-costs">What it costs</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/austin0/clink"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/wall-light.webp">
  <img src="docs/images/wall.webp" alt="The clink camera wall: the selected camera full size with a CCTV-style overlay and a Watch live button, and the other cameras in a numbered rail on the right." width="100%">
</picture>

<p align="center"><sub>Illustrated camera scenes, not real footage.</sub></p>

Blink has no public API and no local video stream. clink signs in to your Blink account the way the
Blink app does, opens Blink's own live-view relay, and plays it in your browser, all from a Worker and a
Container on your Cloudflare account. Nothing runs at home and nothing runs when you aren't watching.

## Features

| | |
|---|---|
| **Live view** | Full-quality H.264 with camera audio, about half a second behind real time. No re-encoding. |
| **Picture tools** | Brightness, contrast and sharpening per camera, snapshots, full screen. |
| **Camera settings** | Night vision, IR intensity, motion sensitivity, clip length and more, saved to the camera through Blink. |
| **Five-minute limit handled** | Blink ends every live view after about five minutes; clink starts a new one for you. |
| **Camera wall** | The selected camera full size, plays live in place, with the rest in a numbered rail. Keyboard: 1–9 pick, Enter watch, Esc stop, F full screen, M mute. |
| **Cameras at a glance** | Latest snapshot, battery, Wi-Fi, temperature and last motion for every camera. |
| **Arm and disarm** | Each Blink system, from the dashboard. |
| **Passkeys only** | No passwords. Sign in with Face ID, Touch ID, Windows Hello or a security key. |
| **Scale to zero** | The bridge wakes when you open a camera and sleeps a few minutes after you stop. The camera list and thumbnails are cached, so just opening the dashboard doesn't wake it. |
| **Dark and light** | Desktop and phone. |

## Set it up

1. Press **Deploy to Cloudflare** above. It asks for one secret, `SETUP_CODE`: make it long and
   random (`openssl rand -base64 24`).
2. Open your Worker's URL, enter the setup code, and create a passkey.
3. Link your Blink account (email, password, then the code Blink sends you).

You need the Workers Paid plan, because Containers are not on the free plan. clink uses Blink's
unofficial API, so read [Things to know](docs/self-hosting.md#things-to-know-before-you-rely-on-it)
before relying on it. The
**[self-hosting guide](docs/self-hosting.md)** covers custom domains, Cloudflare Access, recovery and
local development.

## How it's built

```text
browser ──passkey session──► Worker ──► Durable Object ──► Container (bridge)
                              │            │                 Python · blinkpy · ffmpeg
                              │            └─ passkeys, sessions, Blink token, cache
                              └─ dashboard (React, static assets)
                                                              │
                                                              ▼
                                                   Blink cloud · IMMIS live relay
```

| Piece | Used for |
|---|---|
| Worker (Hono, TypeScript) | Passkey sign-in, every access check, routing to the bridge |
| Durable Object | Starts and stops the container; stores passkeys, sessions, the Blink refresh token and the camera cache |
| Container | The bridge: Blink sign-in and API (blinkpy), live view remuxed to fragmented MP4 by ffmpeg, over a WebSocket |
| Workers Static Assets | The dashboard (React, Tailwind) |

The bridge can't run in a plain Worker: blinkpy reaches Blink's live relay by IP address with
certificate checks turned off, which a Worker's outbound sockets can't do, and the remux needs ffmpeg.

## What it costs

Containers bill only while running, in 10 ms steps, on top of the Workers Paid plan ($5/month). The
bridge runs at the `lite` size (1/16 vCPU, 256 MiB): measured, it wakes in about 5 seconds, shows the
first video about 4 seconds after you open a camera, and uses about 4% of a vCPU and 100 MiB while
streaming. At that size the plan's included usage covers about 100 hours of awake bridge a month. A
live view keeps it awake for the stream plus `IDLE_MINUTES` (3 by default), so that's several hundred
views before you pay anything extra, and under a cent per awake hour after that.

## Development

```sh
npm install && npm --prefix web install
cp .dev.vars.example .dev.vars     # set SETUP_CODE
npm run dev                         # Worker on :8787 (needs Docker for the bridge)
npm run web:dev                     # dashboard with hot reload, proxied to the Worker
npm test                            # Worker tests (auth and routing)
npm run test:bridge                 # bridge tests (Python)
```

## License

GPL-3.0. clink's bridge is derived from [Blink / Live](https://github.com/softstaticx/blink-tizen-security-dashboard);
see [NOTICE.md](NOTICE.md). Not affiliated with Blink, Amazon or Cloudflare.
