# Campfire

**A cozy download manager for Windows, with a tiny raccoon to keep you company.**

Connect Chrome or Edge to send direct downloads to Campfire, or drop a file link into the app. A pixel-art fire grows as the download progresses. When the file lands, the raccoon toasts a marshmallow for your collection.

[**Try the live demo**](https://campfire-downloads.idealbeech513.chatgpt.site) · [**Download for Windows x64**](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Watch the demo](https://github.com/ayushagarwal-code/campfire/releases/download/v1.0.0/Campfire-demo.mp4) · [Connect your browser](#connect-chrome-or-microsoft-edge) · [Release notes](https://github.com/ayushagarwal-code/campfire/releases/latest)

![Campfire showing the download list beneath a lakeside campsite at sunset](docs/campfire.png)

## New in 1.0

On your first launch, choose where to save files, decide whether Campfire should start with Windows and connect a browser if you like. Open **Settings → Theme** to pick Light, Dark or System. Turn on **Download notifications** for a grouped alert when files finish. Alerts leave filenames and links off the lock screen.

**Upgrading from 0.5?** Your existing profile imports automatically. Campfire keeps your history, scheduled jobs, settings, weather, companions and marshmallows. SQLite now saves downloads and rewards together. Campfire also keeps a local recovery copy. If the database is damaged and recovery succeeds, review your paused jobs before resuming them.

## What you can do

- **Plan a batch.** Paste a list, import a text file or [schedule downloads](#plan-and-organize-downloads) for later. Move a queued file to the front or pause and resume the whole queue.
- **Control bandwidth.** [Transfer settings](#tune-your-downloads) let you set a shared speed limit, retry temporary failures and use up to eight connections for a large file.
- **Keep working.** Pin the campsite above other windows in mini mode or hide it in the Windows system tray. The installer starts Campfire in mini mode at sign-in. You can switch off **Settings → Start with Windows**.
- **Make the campsite yours.** Spend earned marshmallows on [companions](#customize-your-campsite), pick the weather, switch on crackling fire sounds or reduce motion.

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
> Campfire v1.0.0 lacks a Windows publisher certificate. SmartScreen may show an unknown publisher warning. Compare the SHA-256 value from `Get-FileHash .\Campfire-Setup-x64.exe -Algorithm SHA256` in PowerShell with the [published checksums](https://github.com/ayushagarwal-code/campfire/releases/latest/download/SHA256SUMS.txt).

## Plan and organize downloads

**Add links.** Press **Ctrl+N** and paste up to 100 direct links, one per line, or choose **Import .txt**. Repeated links within a batch count once. Campfire skips links already active or scheduled unless you select **Include links already in progress**. Existing files keep their names. Campfire numbers new copies to avoid overwriting them.

**Start later.** Turn on **Schedule for later** and choose a local date and time up to 365 days ahead. Use the **Scheduled** tab to edit a time, start early or cancel. Scheduled files join the queue when due. If Campfire is closed or the PC is asleep, missed jobs join when the app reopens or the PC wakes.

**Run in the background.** Choose **Hide to system tray** to keep downloading. Enable **Settings → Close to system tray** to make the close button do this every time. This is off by default. Right-click the tray icon for queue controls or **Quit Campfire**. Choose **Save and quit** when prompted to keep supported transfers.

**Find files.** Press **Ctrl+F** to search filenames and filter by file type. Open a finished file’s folder in Explorer from its row. To sort new files into subfolders such as Documents, Images or Archives, enable **Settings → Organize by file type**. This is off by default and leaves existing files in place.

## Customize your campsite

Click the marshmallow counter to open **Your campsite**. Each finished download earns one marshmallow. Use the **Shop** to unlock Pip the frog, Clover the rabbit, Maple the owl or Ember the fox. Invite any unlocked companion back for free. The sky starts clear. Pick fireflies, rain or snow, or select **Changing** to cycle through the four scenes every four minutes.

**Achievements** tracks eight milestones. **Statistics** shows completed files, total bytes, the largest file, browser downloads and successful retries. Clearing the list keeps your files, totals and rewards. When upgrading, Campfire keeps your marshmallow balance and can count earlier file sizes only for downloads still in your history.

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

**Already using the extension?** After updating to v1.0.0, reload **Campfire for Windows** at `chrome://extensions` or `edge://extensions`. Allow the context menu permission if prompted.

Right-click a file link and choose **Download with Campfire**, or paste a **Direct file link** into the extension. Both work with automatic capture off. Under **Skip automatic capture**, list download domains that should stay in the browser, one per line.

**To turn off automatic capture**, open the extension and switch off **Capture downloads**. To disconnect permanently, remove the extension from that browser. Managed browsers may require administrator approval for unpacked extensions.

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
| `node scripts/launch-smoke.cjs` | Verify new preferences and relaunch with an isolated profile |
| `node scripts/productivity-smoke.cjs` | Test schedules, the queue, file sorting and campsite rewards |
| `npm run build:site` then `npm run smoke:site` | Build the static site and check its local interactive demo |
| `go test -C native ./...` | Check the native messaging helper |
| `node native/smoke.cjs` | Exercise the compiled Windows helper and local named pipe after building |
| `node scripts/browser-smoke.cjs` | Test an installed copy on a clean Windows test account with Chrome for Testing. Set `INSTALLED_APP` to the path of Campfire.exe and run `npx playwright-core install chromium --no-shell` first |
| `node scripts/transfer-smoke.cjs` | Test queueing, throttling, retry and resume after closing the installed app. Set `INSTALLED_APP` on a clean Windows test account first. |
| `node scripts/productivity-smoke.cjs` | Exercise batches, scheduling, duplicate checks, queue priority, search and file sorting. Set `INSTALLED_APP` on a clean Windows test account to check tray controls too. |
| `npm run dev` | Preview the interface with simulated downloads in a browser |
| `npm run dist:win` | Build the x64 Windows installer, ZIP and checksums in `dist/` on Windows |

See the [publisher guide](RELEASE.md) for signing and releasing an update. The bundled Nunito font uses the [SIL Open Font License](ui/assets/Nunito-OFL.txt).
