<div align="center">

<img src="frontend/assets/icon-transparent130.png" width="82" alt="Jellyfin Fast">

# Jellyfin Fast

**A lightweight Jellyfin client for LG webOS**<br>
Browse with a remote, play directly and find new titles through Seerr.

[**Download webOS IPK**](https://github.com/shehatesdenis/jellyfin-webos-fast/releases/download/v1.6.0/org.jellyfin.webos.fast_1.6.0_all.ipk) · [Android TV](https://github.com/shehatesdenis/jellyfin-webos-fast/tree/android-tv) · [Русская инструкция](FAST.md) · [Authentik setup](pairing/README.md)

</div>

![Home with a featured movie and two Seerr downloads](docs/screens/home.jpg)

| Resume a movie and choose tracks | Request a title through Seerr |
| --- | --- |
| ![Movie details](docs/screens/details.jpg) | ![Seerr request](docs/screens/seerr.jpg) |

<sub>Actual client screens rendered with fictional titles and original demo artwork. The interface is in Russian.</sub>

## Viewers and connection settings in 1.6.0

Use **Профиль → Добавить аккаунт** to sign in another viewer on the same server. Select **Кто смотрит?** to switch, or choose a viewer when reconnecting. Anyone with the remote can access saved viewers. Sign out removes only the selected account.

Open **Настройки подключения** from the server picker, login or profile. Configure Jellyfin over HTTPS, an optional app-specific CA, a DNS-over-HTTPS endpoint and the optional Authentik pairing service. Test the connection before saving. Reset restores the Home defaults or the public server picker. See [FAST.md](FAST.md) for the controls.

## Home and requests

**Главная** picks an unwatched movie from your library and shows six recent additions. The two active requests on the right use dimmed covers. Select **Заявки** to browse your requests. **Jellyfin Web** opens the server interface for features outside the fast catalogue, including other media libraries. It has a separate session and depends on the device browser.

![Movie grid with remote focus](docs/screens/library.jpg)

The client matches the last 100 Seerr requests to your account through Jellyfin Enhanced. It also remembers up to 24 locally requested titles for 30 days per server and user. Visible downloads refresh every 30 seconds. The percentage uses the total bytes and remaining bytes of the reported files. An unknown size shows a status instead. At 100% the app waits for the library ID before offering playback. Seerr and the download client may update at different intervals.

## Why Fast?

The catalogue and player run locally. Only twelve cards are on screen, and a single focus outline moves between them. Jellyfin Web loads only when selected from the top bar or profile. The independent app ID `org.jellyfin.webos.fast` lets you keep the original Jellyfin client installed.

## Install on your TV or projector

1. Download the file ending in `_all.ipk` from [the webOS release](https://github.com/shehatesdenis/jellyfin-webos-fast/releases/tag/v1.6.0). The source archives are for developers.
2. On a stock device, follow [LG’s Developer Mode guide](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). Pair your device with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) and install the downloaded IPK. If you already manage a rooted device, use your existing IPK installer.
3. Launch **Jellyfin Fast**. Select a discovered Jellyfin server or enter its full address, including any port and base path. Use HTTPS with a trusted certificate. Plain HTTP exposes credentials and session data to the network.
4. Choose **Быстрое подключение** for Quick Connect and confirm the displayed code in a signed-in Jellyfin client. You can also use your Jellyfin username and password.

The server address starts blank. The app stores the session token locally on the device. Use **Профиль → Выйти из аккаунта** to sign out. The optional Jellyfin Web interface has its own session.

## What works

- Browse recent additions, movies, series, episodes, favourites and in-progress videos. Choose a section with Left/Right and OK, then press Down to enter it.
- Move between 12 visible cards using a single focus outline. Arrow navigation reuses existing cards without requesting a new page.
- Search Jellyfin and optionally Seerr. For Seerr, configure the [Jellyfin Enhanced](https://github.com/n00bcodr/Jellyfin-Enhanced) integration on your server and allow the relevant users to request media. The client uses the plugin’s proxy. No Seerr API key belongs in the TV app.
- Use the red and green remote buttons to switch search sources, or use the on-screen buttons. A series request covers all seasons. Requests require confirmation.
- Play, pause, seek by ten seconds, resume and skip marked intros. The direct playback profile covers H.264 with AAC or AC3 in MP4, M4V and MKV.

### Choosing an audio track

Open **Звук** on a movie or episode. The list preserves embedded track names such as the dubbing studio alongside Jellyfin’s language and format label. Press OK to select a track or Back to cancel. A studio name can only appear if the server provides it.

The app remembers the chosen dub across seasons on this device for each Jellyfin account and server. It matches track metadata even if the stream index changes. When the match is missing or ambiguous, the episode uses automatic selection without erasing the preference. Select **Авто** to clear it.

During an Intro or Outro segment marked by Jellyfin, press **Up** or click the visible skip button. Playback jumps to the end of that segment, preserving any scene after the credits.

![Audio track selection](docs/screens/audio.jpg)

## Compatibility and privacy

The development build was tested on an LG HF65LSR running webOS 4.1 with Chromium 53. Live checks covered Quick Connect, direct Authentik sign-in with a private CA, Seerr search and direct MKV playback. Device support varies. Server transcoding, burned-in subtitles, audio output and real Seerr request submission still need further hardware testing. This is a subset of Jellyfin Enhanced features.

Seerr posters load from TMDB. Older devices can optionally allow an insecure HTTP fallback for public artwork in **Профиль**. It is off by default. Jellyfin credentials are never sent to TMDB.

## Build

With Node.js and npm installed, run

```sh
npm ci
npm run package
npm run manifest
```

To regenerate the demo screens, install Playwright and Google Chrome, then run `node tests/screens.cjs`.

The IPK and webOS Homebrew manifest appear in `build/`. See [FAST.md](FAST.md) for the local Playwright smoke test and its FFmpeg fixture.

## Attribution

Based on [jellyfin/jellyfin-webos at 407a130](https://github.com/jellyfin/jellyfin-webos/tree/407a1307bf6bf19041674ea7ee1fbbc2fb33577c). This independent community project is distributed under [MPL 2.0](LICENSE). See [contributors](CONTRIBUTORS.md), the [bundled webOS library license](frontend/webOSTVjs-1.2.11/LICENSE-2.0.txt) and [Jellyfin UX](https://github.com/jellyfin/jellyfin-ux) for original artwork and attribution.

## SyncPlay

Open **Профиль → SyncPlay** to create or join a group on the same Jellyfin server. You can enter a group name or use your account name. Select a movie or episode in the catalogue. Pause, resume, seek and skip apply to the group. Back during playback disconnects this TV. Your Jellyfin user needs SyncPlay access and any reverse proxy must support WebSocket upgrades on `/socket`.

## Updates

At startup, **Обновить** starts installation of a newer signed release. **Позже** dismisses the prompt for this launch. Android handles any required permission and installation confirmation. A device stuck on the previous updater may need one manual upgrade with the same signing key. Keep app data intact.

Open **Обновления** from the server picker, sign-in screen or profile. Confirm the new version to install it in place. Android TV may ask for permission to install packages and opens the system installer. On webOS, use Homebrew Channel or install the IPK over the existing app with webOS Dev Manager.

**Moving from an older custom build?** Install your current Home build first and open it once to save the profile and CA locally. Future public updates can reuse them. Keep the same app ID and Android signing key. Never uninstall or clear app data. A revoked or expired session still requires sign-in.

The client checks a signed release list and the package SHA-256. Android also checks the app ID, version and signer. Fork maintainers should configure their own repository and verification key before building. Run `node tools/sign-updates.js /path/to/private-key /path/to/public-packages` with both public artifacts and publish the resulting `updates.json` on main. Keep the signing key outside Git.

## Authentik sign-in

![TV sign-in with a demonstration QR code](docs/screens/login.jpg)

[Authentik icon from Simple Icons](https://cdn.simpleicons.org/authentik)

With a configured profile, the TV shows a QR code on the right as soon as the sign-in screen opens. Scan the locally generated QR, sign in with Authentik on your phone and approve the TV. No code entry is required. This needs the [pairing service and a device profile](pairing/README.md). The regular Quick Connect and password options remain available.

The webOS service uses your public CA certificate only for the configured Jellyfin and pairing hosts. It does not modify the TV trust store. The full web interface can also load through the private profile. It uses a separate login. The private service relays SyncPlay WebSocket connections for the fast catalogue only. See the [QR generator license](frontend/vendor/qrcode.LICENSE.txt).
