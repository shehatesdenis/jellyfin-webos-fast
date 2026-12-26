# Optional Authentik pairing

This component integrates with Jellyfin SSO Authentication (provider name `Authentik`) using its OIDC start, redirect and Auth endpoints. It requires its own HTTPS hostname, a reverse proxy and a configured connection profile. It does not use Quick Connect. The ordinary Jellyfin client and normal web login can stay in place.

## Server

1. Use a dedicated hostname with a valid certificate and DNS accessible to the TV and phone. Add one strict redirect URI to the existing Authentik provider, for example `https://tv-login.example.org/sso/OID/redirect/Authentik`. Keep existing callbacks.
2. In this directory create a local `.env` with `PAIR_HOST` and `AUTH_HOST` (hostnames only), `JELLYFIN_BACKEND` (host:port on a trusted isolated network), `JELLYFIN_ID` (server ID), and `PROXY_NETWORK` (external Docker network shared with the reverse proxy). The Jellyfin backend must trust the pairing service as a proxy so that the generated redirect uses the correct HTTPS scheme and hostname.
3. Run `docker compose up -d`. Terminate HTTPS at the reverse proxy. Forward the dedicated virtual host to `http://jellyfin-fast-pairing:8080`. Preserve the original Host and Origin. Disable request logging for the callback and rate-limit new pairings. Keep the service internal. Traffic between proxy, pairing service and Jellyfin uses HTTP on the private network.
4. Use a single instance. Tickets live in memory for up to five minutes. Restarting invalidates them. No database or Authentik client secret is needed by the pairing service. It handles Jellyfin session responses, so protect it as part of your authentication infrastructure.

## Private IPK

Copy the frontend and services into a separate private build directory. In that copy create `services/local-profile.json` with fields `server` (lowercase Jellyfin ID without hyphens), `jellyfinHost`, `pairHost` (hostnames with optional HTTPS ports) and `ca` (public PEM CA certificate as a JSON string). Use HTTPS at both hosts with Jellyfin at the root path. Never include a private key. The certificate is used by the app's local webOS service, which binds to loopback only. Phone trust is independent.

Both platforms also accept optional fields `authEnabled` (defaults to true with a pairing host), `dns` (an HTTPS resolver URL or a numeric IPv4 address) and `dnsMode` (`system`, `auto` with system fallback, `strict` for HTTPS only, or `udp` for unencrypted DNS on port 53). The HTTPS resolver uses system trust independently of the media CA. Only the two configured hosts use this resolver. Omit these fields for system DNS. Connection settings on the TV override the bundled profile until reset.

Package from the private directory with `ares-package --no-minify --outdir build services frontend`. Keep that IPK private. The public build must contain no local profile. Verify the TLS chain, QR sign-in and regular login before distribution. The client relies on the plugin's current callback format. Re-test after plugin upgrades.

## Private Android TV APK

Configure the server above. Use the same four JSON fields as for the private IPK. Save the file as `android/local-profile.json` (ignored by Git). The profile is only used when explicitly selected.

```sh
cd android
./gradlew clean :app:assembleDebug -PprivateProfile=local-profile.json
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

On first launch the private Android build connects to the configured Jellyfin HTTPS URL automatically. Later launches respect the saved server and auto-connect preference. The public APK starts with an empty address. Select **Войти через Authentik**, scan the QR with a phone that trusts the certificate and confirm your device. Quick Connect and password login remain available separately.

Only the two exact hosts use the supplied CA. Other HTTPS connections use system trust. The private APK contains the hostnames, server ID and public CA certificate. Keep it private. Do not put credentials, private keys or session data in the profile. For a public build run a clean build without the property and verify that the generated profile is null and no CA file is present.
