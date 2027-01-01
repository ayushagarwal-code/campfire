# Campfire

**A cozy download manager for Windows, with a tiny raccoon to keep you company.**

Connect Chrome or Edge to send direct downloads to Campfire, or drop a file link into the app. A pixel-art fire grows as the download progresses. When the file lands, the raccoon toasts a marshmallow for your collection.

[**Download for Windows x64**](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Watch the 32-second demo](https://github.com/ayushagarwal-code/campfire/releases/download/v0.3.0/Campfire-demo.mp4) · [Connect your browser](#connect-chrome-or-microsoft-edge) · [Release notes](https://github.com/ayushagarwal-code/campfire/releases/latest)

![Campfire showing the download list beneath a lakeside campsite at sunset](docs/campfire.png)

## What you can do

- **Keep working in mini mode.** Pin the campsite above other windows and check progress, speed and time remaining at a glance.
- **Queue a batch.** Set a shared speed limit and let Campfire retry temporary failures. [Transfer settings](#tune-your-downloads) also let you use up to eight connections for a large file.
- **Take a break.** Choose **Save and quit** to keep your queue and resume supported downloads when you reopen Campfire.
- **Find your files.** Jump to a finished file in Explorer. If a name is already taken, Campfire adds a number to preserve the original file.
- **Make the campsite yours.** Switch on crackling fire sounds, reduce motion or keep the scene quiet. Each completed file adds one marshmallow. Clearing the list keeps your files and rewards.
- **Pick up at sign-in.** The installer starts Campfire in mini mode when you sign in to Windows. Switch off **Settings → Start with Windows** whenever you like.

## Get started

| If you want to… | Here's how |
| --- | --- |
| Install Campfire | Run the [Windows x64 installer](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe). It includes the Chrome and Edge extension. |
| Update from an earlier version | Open **Settings → Check for updates**, download the new version, then choose **Restart and update**. |
| Start a download by hand | Drag in an HTTP or HTTPS file link, paste it with **Ctrl+V**, or press **Ctrl+N** to open **New download**. |
| Choose where files go | Open **Settings → Download folder → Change**. Browser downloads taken over by Campfire use this folder too. |
| Try it without installation | Extract the whole [Windows ZIP](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-windows-x64.zip) and open `Campfire.exe`. Use the installer to connect a browser. |

> **Windows signing notice**
>
> Releases through v0.3.0 lack a Windows publisher certificate. SmartScreen may show an unknown publisher warning. Compare the SHA-256 value from `Get-FileHash .\Campfire-Setup-x64.exe -Algorithm SHA256` in PowerShell with the [published checksums](https://github.com/ayushagarwal-code/campfire/releases/latest/download/SHA256SUMS.txt).

## Tune your downloads

Open **Settings → Transfer settings → Edit**, or use the button beside the download folder.

| Control | Default | What it does |
| --- | --- | --- |
| Simultaneous downloads | 3 | Run 1–8 files at once. Extra files wait in order. Pausing a file frees a slot. |
| Connections per file | 4 | Choose 1, 2, 4 or 8 connections. For files of at least 4 MiB, Campfire can fetch parts in parallel when the server supports byte ranges and supplies a reliable file identifier. |
| Total speed limit | Unlimited | Enter a shared limit in KB/s. For example, 500 covers all your active downloads together. Clear the field to remove the limit. |
| Automatic retries | 3 | Retry temporary connection or server failures up to five times, or switch retries off. |
| Remember browser downloads | Off | Allow Windows to encrypt and save unfinished browser links for the next session. |

**What happens after a restart?** Active files continue, queued files wait for their turn and paused files stay paused. Campfire checks the saved bytes and server response before reusing partial files. If the file changed or the server cannot resume, the transfer starts over. A link that has expired needs a fresh link from the website.

## Connect Chrome or Microsoft Edge

The extension comes with **Campfire v0.2.0 and later**. Enable it once in each browser profile where you want automatic capture.

1. In Campfire, open **Settings → Browser downloads → Set up** and click **Copy path**.
2. Enter `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Turn on **Developer mode** and choose **Load unpacked**. Paste the copied path into the folder picker and select the **extension** folder.
4. Open **Campfire for Windows** from your browser's Extensions menu and choose **Check connection**. This can open Campfire in mini mode.
5. Try a direct download, such as a ZIP from a public website. Look for the **Browser** label in the Campfire list.

![Campfire’s browser setup dialog showing where to copy the extension folder path](docs/browser-setup.png)

**To turn it off**, open the extension and switch off **Capture downloads**. To disconnect permanently, remove the extension from that browser. Managed browsers may require administrator approval for unpacked extensions.

### Which files go where?

| What you download | What happens |
| --- | --- |
| A supported direct file, such as a ZIP, photo or PDF | Campfire checks the server response and destination, then takes over the transfer. |
| A file that requires browser cookies, a sign-in or a generated blob link | The browser keeps the download. |
| An installer, script, flagged file, private-network link or nonstandard port | The browser handles its own security checks. |
| A file that finishes before capture, or a transfer Campfire cannot accept | The download stays in the browser. |

The extension briefly pauses an eligible download. After Campfire accepts the file, the extension cancels the browser copy. A **Canceled** entry in the browser is normal if the file appears in Campfire. Only the Campfire copy should finish.

For more details, see [how the extension works](docs/browser-extension.md) and [what Campfire stores](PRIVACY.md).

## Updates and troubleshooting

Campfire checks GitHub Releases at launch and daily while open. You can disable automatic checks in Settings. Each update is checked against Campfire's embedded verification key, then verified again before installation. Finish or cancel any downloading, queued, retrying or paused files before installing the update. Campfire backs up your history and settings first.

- **The extension cannot connect.** Check that you used the Windows installer, loaded the folder from the installed app and enabled the extension in the current browser profile. Click **Check connection** again.
- **An unfinished browser download disappeared after quitting.** Browser links stay in memory by default. Start the download again on the original website. Turn on **Remember browser downloads** in Transfer settings to keep future links on this PC.
- **You're moving the ZIP copy.** Turn off startup before moving it. An in-app update installs the newer copy in the standard Windows location. Use the installed copy going forward.
- **You found a bug.** [Open an issue](https://github.com/ayushagarwal-code/campfire/issues/new) with your Windows, browser and Campfire versions, what you did and what you expected. Remove private download URLs, tokens, account details and local paths first.

## Development

Use Node.js 24 and npm. Windows packaging also requires Go 1.26 or later. Run `npm ci` and `npm start` to open the Electron app.

| Command | Purpose |
| --- | --- |
| `npm test` | Run transfer, persistence, startup and update tests |
| `npm run smoke` | Exercise the desktop app with a local HTTP server and an isolated profile |
| `go test -C native ./...` | Check the native messaging helper |
| `node native/smoke.cjs` | Exercise the compiled Windows helper and local named pipe after building |
| `node scripts/browser-smoke.cjs` | Test an installed copy on a clean Windows test account with Chrome for Testing. Set `INSTALLED_APP` to the path of Campfire.exe and run `npx playwright-core install chromium --no-shell` first |
| `node scripts/transfer-smoke.cjs` | Test queueing, throttling, retry and resume after closing the installed app. Set `INSTALLED_APP` on a clean Windows test account first. |
| `npm run dev` | Preview the interface with simulated downloads in a browser |
| `npm run dist:win` | Build the x64 Windows installer, ZIP and checksums in `dist/` on Windows |

See the [publisher guide](RELEASE.md) for signing and releasing an update. The bundled Nunito font uses the [SIL Open Font License](ui/assets/Nunito-OFL.txt).
