# Campfire

A tiny raccoon keeps you company while your files download. The fire grows with progress, and each finished file earns a toasted marshmallow.

[**Download for Windows x64**](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Watch the 25-second demo](https://github.com/ayushagarwal-code/campfire/releases/download/v0.1.0/Campfire-demo.mp4) · [All releases](https://github.com/ayushagarwal-code/campfire/releases)

![Campfire showing a lakeside campsite and a completed download](docs/campfire.png)

## First run

Run `Campfire-Setup-x64.exe` on 64-bit Windows. The installer registers Campfire for your Windows account. It opens in a small always-on-top window when you sign in. Turn off **Settings → Start with Windows** any time.

**Version 0.1.0 has no Windows publisher certificate.** Windows may show an unknown publisher or SmartScreen warning. The release includes SHA-256 checksums for the installer and ZIP. To compare your download with the published checksum, run `Get-FileHash .\Campfire-Setup-x64.exe -Algorithm SHA256` in PowerShell.

To try Campfire without installing, extract the entire [ZIP](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-windows-x64.zip) and run `Campfire.exe`. Startup is opt-in for this copy. Turn it off before moving the folder. Updating from the ZIP installs the new version in the regular Windows install location. Use that installed copy going forward.

## Start a download

1. Drop a direct HTTP or HTTPS file link onto the window, paste it with **Ctrl+V**, or choose **New download** with **Ctrl+N**. Campfire manages links you give it. Downloads started separately in a browser stay in that browser.
2. Pick a destination and start the download. Existing files are preserved by choosing a new name for duplicates.
3. Switch to mini mode to keep the fire in view while you work. Turn on ambient sound with the speaker, or reduce motion in Settings.
4. Click the folder next to a finished file to find it in Explorer. Clearing completed entries keeps your files and marshmallows.

Pause holds the current connection. If the server disconnects or you quit before the transfer finishes, retry starts from the beginning. Links that require browser cookies may need a fresh direct link.

## Updates and local data

Campfire checks GitHub Releases at launch and daily while open. Automatic checks are optional. In **Settings**, choose **Check for updates**, **Download v…**, then **Restart and update**. Finish or cancel active and paused downloads before restarting. Campfire verifies the installer signature against its embedded update key and checks the file again before launching it.

Files stay in your chosen download folder. The app stores history, rewards, preferences and the folder choice separately from its installation in `%APPDATA%\Campfire`. Before starting the installer it saves a copy of `campfire.json` as `campfire.json.before-update`. Sound and motion settings live in the same profile's local storage. Keep the profile and backups private. Completed entries store the local path, while unfinished entries can contain the original link, including any temporary access token needed for retry.

## Development

Use Node.js 24 and npm. Run `npm ci` and `npm start` to open the Electron app.

| Command | Purpose |
| --- | --- |
| `npm test` | Run transfer, persistence, startup and update tests |
| `npm run smoke` | Exercise the desktop app with a local HTTP server and an isolated profile |
| `npm run dev` | Preview the interface with simulated downloads in a browser |
| `npm run dist:win` | Build the x64 Windows installer, ZIP and checksums in `dist/` on Windows |

See the [publisher guide](RELEASE.md) for signing and releasing an update. The bundled Nunito font uses the [SIL Open Font License](ui/assets/Nunito-OFL.txt).
