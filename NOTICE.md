# Notices and attribution

clink is licensed under the GNU General Public License, version 3 (`LICENSE`).

It is an independent project, not affiliated with Blink, Amazon or Cloudflare. “Blink” is a
trademark of Immedia Semiconductor, Inc. / Amazon.

## Derived from Blink / Live

The bridge in `container/bridge/` (the Blink session manager, camera options, and the live-view
pipeline that remuxes Blink's stream to fragmented MP4) and the browser player's live-edge logic come
from **Blink / Live**, a Tizen TV dashboard for Blink cameras, licensed GPL-3.0:

- <https://github.com/softstaticx/blink-tizen-security-dashboard>

clink drops the TV app and its HLS and raw-TS paths, and adds the Cloudflare Worker, passkey
sign-in, the Containers lifecycle and a new web dashboard.

## Upstream work used or referenced

### blinkpy

- <https://github.com/fronzbot/blinkpy>, MIT License
- Installed from a pinned upstream commit by `container/requirements.txt`; it performs Blink
  sign-in and opens the IMMIS live-view relay. No blinkpy source is vendored here.

### blink2video

- <https://github.com/nico579/blink2video>, GPL-3.0
- Blink / Live's live-view design (MPEG-TS → fragmented MP4 with `-c:v copy`, the audio
  `delay_moov` detail, the five-minute session limit) was built after studying blink2video.

### blink-liveview-middleware / immi2mpeg

- <https://github.com/amattu2/blink-liveview-middleware>
- <https://github.com/Wilkware/immi2mpeg>
- Protocol documentation for the IMMIS authentication frame, keep-alives and command polling.

### SimpleWebAuthn

- <https://github.com/MasterKale/SimpleWebAuthn>, MIT License
- Passkey registration and sign-in.
