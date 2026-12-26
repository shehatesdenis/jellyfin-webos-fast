<div align="center">

<img src="frontend/assets/icon-transparent130.png" width="82" alt="Jellyfin Fast">

# Jellyfin Fast · Android TV

**A lightweight Jellyfin client for Android TV and Google TV**<br>
Browse with a remote, play directly and find new titles through Seerr.

[**Download signed APK · Preview**](https://github.com/shehatesdenis/jellyfin-webos-fast/releases/download/android-tv-v1.4.3/Jellyfin-Fast-Android-TV-1.4.3.apk) · [LG webOS](https://github.com/shehatesdenis/jellyfin-webos-fast/tree/main) · [Authentik setup](pairing/README.md#private-android-tv-apk)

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

The same local catalogue powers the webOS and Android TV editions. It keeps twelve cards on screen and moves a single focus outline. Android handles remote buttons, discovery and video playback through Media3 ExoPlayer. Jellyfin Web opens separately, without access to the app’s native bridge.

## Install on Android TV

1. Download the signed APK above. This preview targets TVs running Android 7.0 or later with an up-to-date Android System WebView. The package ID is `org.jellyfin.fasttv`.
2. Transfer the APK to your TV and open it with a file manager. Allow that installer to install unknown apps if prompted, then revoke access afterwards. Alternatively, with a paired Android TV device, run `adb install -r Jellyfin-Fast-Android-TV-1.4.3.apk`.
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

Tested on the Android TV 14 emulator with a local test server. Checks covered Quick Connect, navigation, the Seerr trending view, direct H.264 playback, pause, seek, resume and playback reports. A private build reached the Authentik QR screen over HTTPS using an app-specific CA. Phone approval, physical remotes, audio output, transcoding, subtitle rendering and real Seerr requests still need testing on Android TV.

The catalogue uses Android System WebView. If a reverse proxy restricts CORS, allow the origin `https://appassets.androidplatform.net` for the Jellyfin API, including preflight requests with Authorization and Content-Type. Only connect to trusted servers. Use HTTPS for credentials and media.

Seerr posters load from TMDB. Older devices can optionally allow an insecure HTTP fallback for public artwork in **Профиль**. It is off by default. Jellyfin credentials are never sent to TMDB.

## Build

Use JDK 17 and Android SDK 35. Set `ANDROID_HOME` to the SDK directory, then run

```sh
cd android
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Debug builds have a different signature. Switching between debug and release requires uninstalling the previous app and removes its saved session.

### Test without a Jellyfin account

Create `build/test.mp4` using the FFmpeg command in [FAST.md](FAST.md). Run `node tests/android-fixture.cjs` from the repository root and `adb reverse tcp:18096 tcp:18096` in another terminal. Enter `http://127.0.0.1:18096` on the emulator, select Quick Connect and open the first film. The fixture automatically approves a fictional account and reports playback events. Stop it and remove the mapping with `adb reverse --remove tcp:18096` after testing.

To regenerate the demo screens, install Playwright and Google Chrome, then run `node tests/screens.cjs`.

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

The public APK contains no local profile. [Build a private APK](pairing/README.md#private-android-tv-apk) to preconfigure trust for the two hosts, or enter your public CA in connection settings. The device trust store stays unchanged. See the [QR generator license](frontend/vendor/qrcode.LICENSE.txt).
