# Jellyfin Fast for webOS

[Download the latest IPK](https://github.com/shehatesdenis/jellyfin-webos-fast/releases/latest) · [Инструкция на русском](FAST.md)

An unofficial Jellyfin client for LG webOS with a **Russian-language interface**. It runs its own remote-controlled catalogue and player. Jellyfin Web loads only when you choose it in the profile menu. The separate app ID `org.jellyfin.webos.fast` lets you keep the original Jellyfin app installed.

## Install on your TV or projector

1. Download the file ending in `_all.ipk` from [Releases](https://github.com/shehatesdenis/jellyfin-webos-fast/releases/latest). The source archives are for developers.
2. On a stock device, follow [LG’s Developer Mode guide](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). Pair your device with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) and install the downloaded IPK. If you already manage a rooted device, use your existing IPK installer.
3. Launch **Jellyfin Fast**. Select a discovered Jellyfin server or enter its full address, including any port and base path. Use HTTPS with a trusted certificate. Plain HTTP exposes credentials and session data to the network.
4. Choose **Быстрое подключение** for Quick Connect and confirm the displayed code in a signed-in Jellyfin client. You can also use your Jellyfin username and password.

The server address starts blank. The app stores the session token locally on the device. Use **Профиль → Выйти из аккаунта** to sign out. The optional Jellyfin Web interface has its own session.

## What works

- Browse recent additions, movies, series, episodes, favourites and in-progress videos. Choose a section with Up/Down and OK, then press Right to enter the grid.
- Move between 12 visible cards using a single focus outline. Arrow navigation reuses existing cards without requesting a new page.
- Search Jellyfin and optionally Seerr. For Seerr, configure the [Jellyfin Enhanced](https://github.com/n00bcodr/Jellyfin-Enhanced) integration on your server and allow the relevant users to request media. The client uses the plugin’s proxy. No Seerr API key belongs in the TV app.
- Use the red and green remote buttons to switch search sources, or use the on-screen buttons. A series request covers all seasons. Requests require confirmation.
- Play, pause, seek by ten seconds, resume and skip marked intros. The direct playback profile covers H.264 with AAC or AC3 in MP4, M4V and MKV.

## Compatibility and privacy

The development build was tested on an LG HF65LSR running webOS 4.1 with Chromium 53. Live checks covered Quick Connect, Seerr search and direct MKV playback. Device support varies. Server transcoding, burned-in subtitles, audio output and real Seerr request submission still need further hardware testing. This is a subset of Jellyfin Enhanced features.

Seerr posters load from TMDB. Older devices can optionally allow an insecure HTTP fallback for public artwork in **Профиль**. It is off by default. Jellyfin credentials are never sent to TMDB.

## Build

With Node.js and npm installed, run

```sh
npm ci
npm run package
npm run manifest
```

The IPK and webOS Homebrew manifest appear in `build/`. See [FAST.md](FAST.md) for the local Playwright smoke test and its FFmpeg fixture.

## Attribution

Based on [jellyfin/jellyfin-webos at 407a130](https://github.com/jellyfin/jellyfin-webos/tree/407a1307bf6bf19041674ea7ee1fbbc2fb33577c). This independent community project is distributed under [MPL 2.0](LICENSE). See [contributors](CONTRIBUTORS.md), the [bundled webOS library license](frontend/webOSTVjs-1.2.11/LICENSE-2.0.txt) and [Jellyfin UX](https://github.com/jellyfin/jellyfin-ux) for original artwork and attribution.

## Authentik sign-in

Choose **Войти через Authentik** at login or in the profile. This uses the [Jellyfin SSO plugin](https://github.com/9p4/jellyfin-plugin-sso) with an OIDC provider named Authentik and Jellyfin Quick Connect. If the TV uses HTTP, enter the HTTPS address of the same Jellyfin server as seen by your phone. The registered callback must match the server address, base path and provider name.

Scan the QR code, sign in through Authentik on your phone, then approve the TV code in Jellyfin Quick Connect. The QR contains only the SSO start URL. An existing Jellyfin session can also authorize Quick Connect. This feature does not enforce a fresh OIDC login. The [bundled QR generator](frontend/vendor/qrcode.LICENSE.txt) runs locally and is loaded only on demand.
