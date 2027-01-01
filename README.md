# Campfire

A tiny raccoon keeps you company while your files download. The fire grows with progress, and each finished file earns a toasted marshmallow.

[**Download for Windows x64**](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Watch the 25-second demo](https://github.com/ayushagarwal-code/campfire/releases/download/v0.1.0/Campfire-demo.mp4) · [All releases](https://github.com/ayushagarwal-code/campfire/releases)

![Campfire showing a lakeside campsite and a completed download](docs/campfire.png)

## First run

Run `Campfire-Setup-x64.exe` on 64-bit Windows. The installer registers Campfire for your Windows account. It opens in a small always-on-top window when you sign in. Turn off **Settings → Start with Windows** any time.

**Versions 0.1.0 and 0.2.0 have no Windows publisher certificate.** Windows may show an unknown publisher or SmartScreen warning. The release includes SHA-256 checksums for the installer and ZIP. To compare your download with the published checksum, run `Get-FileHash .\Campfire-Setup-x64.exe -Algorithm SHA256` in PowerShell.

To try Campfire without installing, extract the entire [ZIP](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-windows-x64.zip) and run `Campfire.exe`. Startup is opt-in for this copy. Turn it off before moving the folder. Updating from the ZIP installs the new version in the regular Windows install location. Use that installed copy going forward.

## Connect Chrome or Microsoft Edge

Use the Windows installer or update in the app to v0.2.0. The installer registers a local helper for your Windows account and includes the extension. The ZIP alone does not register the helper.

1. Open **Campfire → Settings → Browser downloads → Set up**. Click **Copy path**.
2. In Chrome, open `chrome://extensions`. In Edge, open `edge://extensions`. Turn on **Developer mode** and select **Load unpacked**.
3. Paste the copied path in the folder picker and select the **extension** folder. Do this once per browser profile. Managed browsers may require administrator approval.
4. Open the Campfire extension and select **Check connection**. This can start the app in mini mode. **Capture downloads** is on by default. Turn it off in the extension to keep everything in that browser.

Start a normal download on a website. When possible, Campfire briefly pauses the browser's download and checks the direct file response and destination. After the app accepts the transfer, the extension cancels the browser copy. The browser can show a canceled entry. Watch, pause or cancel the transfer in Campfire. The file lands in Campfire's download folder.

The browser handles files that require cookies or sign-in, blocked or unsafe file types, scripts and installers, private-network URLs, nonstandard ports, private windows, blob links and files that finish too quickly to transfer. If Campfire is unavailable or the response differs, the browser keeps the download. A failure after handoff may require retrying in Campfire or visiting the site again.

The extension uses downloads, native messaging and local extension storage. It sends the proposed final URL, filename, size and file type to the local app. It has no access to browser cookies or page contents. Automatic links can include temporary tokens. Campfire keeps these links in memory only, so unfinished browser downloads need to be restarted from the site after quitting.

## Start a download manually

1. Drop a direct HTTP or HTTPS file link onto the window, paste it with **Ctrl+V**, or choose **New download** with **Ctrl+N**.
2. Pick a destination and start the download. Existing files are preserved by choosing a new name for duplicates.
3. Switch to mini mode to keep the fire in view while you work. Turn on ambient sound with the speaker, or reduce motion in Settings.
4. Click the folder next to a finished file to find it in Explorer. Clearing completed entries keeps your files and marshmallows.

Pause holds the current connection. If the server disconnects or you quit before the transfer finishes, retry starts from the beginning. Links that require browser cookies may need a fresh direct link.

## Updates and local data

Campfire checks GitHub Releases at launch and daily while open. Automatic checks are optional. In **Settings**, choose **Check for updates**, **Download v…**, then **Restart and update**. Finish or cancel active and paused downloads before restarting. Campfire verifies the installer signature against its embedded update key and checks the file again before launching it.

Files stay in your chosen download folder. The app stores history, rewards, preferences and the folder choice separately from its installation in `%APPDATA%\Campfire`. Before starting the installer it saves a copy of `campfire.json` as `campfire.json.before-update`. Sound and motion settings live in the same profile's local storage. Keep the profile and backups private. Completed entries store the local path, while unfinished manually added entries can contain the original link, including any temporary access token needed for retry.

## Development

Use Node.js 24 and npm. Windows packaging also requires Go 1.26 or later. Run `npm ci` and `npm start` to open the Electron app.

| Command | Purpose |
| --- | --- |
| `npm test` | Run transfer, persistence, startup and update tests |
| `npm run smoke` | Exercise the desktop app with a local HTTP server and an isolated profile |
| `go test -C native ./...` | Check the native messaging helper |
| `node native/smoke.cjs` | Exercise the compiled Windows helper and local named pipe after building |
| `node scripts/browser-smoke.cjs` | Test an installed copy on a clean Windows test account with Chrome for Testing. Set `INSTALLED_APP` to the path of Campfire.exe and run `npx playwright-core install chromium --no-shell` first |
| `npm run dev` | Preview the interface with simulated downloads in a browser |
| `npm run dist:win` | Build the x64 Windows installer, ZIP and checksums in `dist/` on Windows |

See the [publisher guide](RELEASE.md) for signing and releasing an update. The bundled Nunito font uses the [SIL Open Font License](ui/assets/Nunito-OFL.txt).
