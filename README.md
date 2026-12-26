<div align="center">

<img src="frontend/assets/icon-transparent130.png" width="82" alt="Jellyfin Fast">

# Jellyfin Fast

**A lightweight Jellyfin client for LG webOS, Android TV and Google TV**

Browse with the remote, pick up where you left off, or watch together using SyncPlay.

[**Download webOS IPK**](https://github.com/shehatesdenis/jellyfin-fast/releases/download/v1.6.1/org.jellyfin.webos.fast_1.6.1_all.ipk) · [**Download Android TV APK**](https://github.com/shehatesdenis/jellyfin-fast/releases/download/android-tv-v1.6.1/Jellyfin-Fast-Android-TV-1.6.1.apk)

[Русская инструкция](FAST.md) · [Release notes](https://github.com/shehatesdenis/jellyfin-fast/releases) · [Build from source](#build-from-source)

</div>

| Device | Release | Source |
| --- | --- | --- |
| LG webOS TVs and projectors | [1.6.1 · IPK](https://github.com/shehatesdenis/jellyfin-fast/releases/tag/v1.6.1) | [main](https://github.com/shehatesdenis/jellyfin-fast/tree/main) |
| Android TV and Google TV, Android 7.0 or later | [1.6.1 Preview · signed APK](https://github.com/shehatesdenis/jellyfin-fast/releases/tag/android-tv-v1.6.1) | [android-tv](https://github.com/shehatesdenis/jellyfin-fast/tree/android-tv) |

Both editions use the same Russian-language catalogue. The grid displays up to 12 cards at a time and moves a single focus outline as you navigate. Android TV uses Media3 ExoPlayer. On webOS, the built-in player uses the device’s media engine.

![Home with a featured movie and two Seerr downloads](docs/screens/home.jpg)

## Install

### LG webOS

Download the IPK above. Enable [Developer Mode](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), pair your TV or projector with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) and install the IPK. If you already have an IPK installer, you can use it instead. The app ID is `org.jellyfin.webos.fast`, so you can keep the official Jellyfin client installed.

### Android TV and Google TV

Download the signed APK above, transfer it to your device and open it with a file manager. If prompted, allow that installer to install apps. You can revoke the permission afterwards. Keep Android System WebView up to date. The app ID is `org.jellyfin.fasttv`.

With a paired device, you can also install or upgrade from a computer using `adb install -r Jellyfin-Fast-Android-TV-1.6.1.apk`.

### Connect to Jellyfin

1. Launch **Jellyfin Fast**. Choose a discovered server or enter its full address, including any port and base path. Use HTTPS with a trusted certificate. Plain HTTP exposes credentials and session data to the network.
2. Select **Быстрое подключение** and confirm the Quick Connect code in a signed-in Jellyfin client, or enter your Jellyfin username and password.
3. Open **Профиль → Добавить аккаунт** to add another viewer. **Кто смотрит?** appears when you reconnect with multiple saved accounts. You can also switch from the profile screen, which shows your name and photo.

Anyone with the remote can select a saved viewer. **Выйти из аккаунта** signs out only the current viewer. The optional **Jellyfin Web** interface opens separately and has its own session.

## Watching with the remote

| Action | Controls |
| --- | --- |
| Browse movies, series, favourites and search | Left/Right moves between sections. Press OK, then Down to enter a section. |
| Resume a movie or episode | Open **Продолжить**. Series posters show the episode title, season, episode number and progress. |
| Pause or resume | Press OK during playback. |
| Seek ten seconds | Press Left or Right during playback. |
| Skip an intro in a movie or episode | Press Up when **Пропустить интро** appears. |
| Start the next episode early | Press Up during the credits when **Запуск следующей серии** appears. |
| Skip movie credits | Press Up when **Пропустить титры** appears. |
| Choose audio or subtitles | Open **Звук** or **Субтитры** on the details screen. |

The next available episode starts automatically when playback ends, including across seasons and in SyncPlay. Back stops playback. Jellyfin segment markers control when the buttons appear. Autoplay also works without markers. The last episode has no next button.

The app remembers your audio choice across seasons on this device for each server and viewer. It matches track names and metadata even when the stream index changes. If a match is missing or ambiguous, the episode uses automatic selection and keeps the preference for later episodes. Choose **Авто** to clear it.

| Resume a movie and choose tracks | Choose a dub |
| --- | --- |
| ![Movie details](docs/screens/details.jpg) | ![Audio track selection](docs/screens/audio.jpg) |

### SyncPlay

Open **Профиль → SyncPlay** to create or join a group on the same Jellyfin server. Pick a movie or episode in the catalogue. Pause, resume, seek and skip apply to the group. Each viewer chooses their own audio track. Back during playback disconnects this TV.

Your Jellyfin user needs SyncPlay access. If you use a reverse proxy, allow WebSocket upgrades on `/socket`.

### Search and requests

**Главная** features an unwatched movie, six recent additions and up to two active requests. To search Seerr and request titles, configure [Jellyfin Enhanced](https://github.com/n00bcodr/Jellyfin-Enhanced) on your server and grant request access to the relevant users. The TV uses the plugin’s proxy and needs no Seerr API key.

Use the on-screen buttons or the red and green remote buttons to switch search sources. A series request covers all seasons and requires confirmation. Open **Заявки** to follow downloads. Visible progress refreshes every 30 seconds. At 100%, the app waits for the title to appear in Jellyfin before offering playback.

| Browse the library | Request a title through Seerr |
| --- | --- |
| ![Movie grid with remote focus](docs/screens/library.jpg) | ![Seerr request](docs/screens/seerr.jpg) |

<sub>These screens use fictional titles and original demo artwork.</sub>

## Connection settings and privacy

Open **Настройки подключения** from the server picker, sign-in screen or profile. Test your settings before saving. Reset restores the bundled Home profile or returns a public installation to the server picker. Saved viewers remain on the device.

- **Server and certificate.** The custom connection profile supports HTTPS hosts with optional ports and Jellyfin at the site root. Paste a public CA certificate in PEM or Base64 format to trust it for the configured Jellyfin and pairing hosts. The device trust store stays unchanged.
- **DNS.** Choose system DNS, DNS over HTTPS with optional system fallback, or an IPv4 resolver over unencrypted UDP on port 53. These settings apply to the configured Jellyfin and pairing hosts. Updates and external images use the device’s normal connection.
- **Authentik.** Configure the [pairing service](pairing/README.md) to show a QR code at sign-in. Scan it on your phone, check the address, sign in and approve the TV. The phone must trust the service’s certificate.
- **Artwork.** Seerr posters load from TMDB over HTTPS. The optional HTTP fallback for public artwork is off by default. Jellyfin credentials are never sent to TMDB.

![TV sign-in with a demonstration QR code](docs/screens/login.jpg)

## Updates

At startup, select **Обновить** to install an available update or **Позже** to dismiss the prompt for this launch. You can check manually under **Обновления** from the server picker, sign-in screen or profile.

- **webOS** uses Homebrew Channel for in-app installation. If an older version cannot check for updates, install the new IPK over the existing app with webOS Dev Manager.
- **Android TV** opens the system installer. If an older version repeatedly opens permission settings, install the signed APK above over the existing app once.

Keep the app installed and preserve its data. For an older custom installation, open your current Home build once before switching to public updates so it can save the profile and CA. A revoked or expired session still requires sign-in.

## Compatibility

The direct playback profile covers H.264 with AAC or AC3 in MP4, M4V and MKV. Other formats depend on server transcoding and the device’s HLS support.

Earlier webOS testing on an LG HF65LSR with webOS 4.1 and Chromium 53 covered Quick Connect, Authentik with a private CA, Seerr search and direct MKV playback. Android TV emulator tests covered navigation, Quick Connect, H.264 playback, playback reports, connection settings and the Authentik QR screen. Audio output, subtitles, transcoding and Seerr request submission still need testing on physical devices.

The Android catalogue uses System WebView. If a reverse proxy restricts CORS, allow the origin `https://appassets.androidplatform.net` for the Jellyfin API, including preflight requests with Authorization and Content-Type.

## Build from source

Clone the branch for your platform. The two branches share the catalogue and have separate packaging tools.

### webOS IPK

With Node.js and npm installed, run

```sh
git clone --branch main https://github.com/shehatesdenis/jellyfin-fast.git jellyfin-fast-webos
cd jellyfin-fast-webos
npm ci
npm run package
npm run manifest
```

The IPK and Homebrew manifest appear in `build/`.

### Android TV APK

Use JDK 17 and Android SDK 35. Set `ANDROID_HOME` to the SDK directory, then run

```sh
git clone --branch android-tv https://github.com/shehatesdenis/jellyfin-fast.git jellyfin-fast-android
cd jellyfin-fast-android/android
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Debug and release builds have different signatures. Use a separate emulator for testing to avoid removing a signed installation and its saved sessions.

### Testing and release signing

See [FAST.md](FAST.md) for the Playwright smoke test and FFmpeg fixture. To test Android without an account, run `node tests/android-fixture.cjs` from the Android branch root and `adb reverse tcp:18096 tcp:18096` in another terminal. Enter `http://127.0.0.1:18096` on the emulator, select Quick Connect and open the first film. Stop the fixture and run `adb reverse --remove tcp:18096` when done. To regenerate demo screens with Playwright and Google Chrome, run `node tests/screens.cjs`.

The updater checks a signed release list and the package SHA-256. Android also checks the app ID, version and signer. Fork maintainers should configure their own repository and verification key before building. Run `node tools/sign-updates.js /path/to/private-key /path/to/public-packages` with both public packages and publish the resulting `updates.json` on `main`. Keep private keys and Home profiles outside Git.

## Attribution

Based on [jellyfin/jellyfin-webos at 407a130](https://github.com/jellyfin/jellyfin-webos/tree/407a1307bf6bf19041674ea7ee1fbbc2fb33577c). This independent community project is distributed under [MPL 2.0](LICENSE). See [contributors](CONTRIBUTORS.md), the [bundled webOS library license](frontend/webOSTVjs-1.2.11/LICENSE-2.0.txt), the [QR generator license](frontend/vendor/qrcode.LICENSE.txt), [Jellyfin UX](https://github.com/jellyfin/jellyfin-ux) and the [Authentik icon from Simple Icons](https://cdn.simpleicons.org/authentik).
