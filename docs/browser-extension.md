# Campfire for Chrome and Microsoft Edge

[Install Campfire for Windows](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Connect your browser](../README.md#connect-chrome-or-microsoft-edge) · [Privacy](../PRIVACY.md)

The Windows installer includes the browser extension. Load it once in each browser profile you use. Open the extension and choose **Check connection** to see which version of Campfire is listening on this PC. This may open the app in mini mode.

**Upgrading from an earlier release?** After installing v0.5.0, open `chrome://extensions` or `edge://extensions`, find **Campfire for Windows** and use the reload button. If your browser asks, approve the new context menu permission. You should see **Direct file link** when you open the extension. If you previously loaded a different folder, load the folder shown under **Settings → Browser downloads → Set up** in the installed app.

## Choose how to send a file

- **Automatic capture.** Click a download link as usual. With **Capture downloads** on, supported files go to Campfire and protected downloads stay in your browser. Switch capture off to keep ordinary downloads in the browser.
- **Right-click a file link.** Choose **Download with Campfire**. The extension icon shows a check mark when the app accepts a download, or an exclamation mark if it cannot confirm the handoff. Open the extension to read the result.
- **Paste a link.** Open the extension, paste a direct HTTP or HTTPS file URL under **Direct file link** and choose **Send to Campfire**.

Both manual actions work with automatic capture off. Use a direct link to a trusted file. A link to a web page, a redirect, or a file that requires browser cookies may fail. A manual send never starts a second download in the browser. If the result is uncertain, check Campfire before clicking the original link again.

## Keep downloads from specific hosts in the browser

Open **Skip automatic capture** in the extension, enter one download domain per line, then choose **Save domains**. For example, `example.com` also covers `files.example.com`. Enter up to 100 domains without a scheme, path, port or wildcard. Remove entries and save again to resume capture for those domains.

The list applies to the original and final download hosts. A site may serve files from a different domain than the page you visit. The extension does not inspect the page. You can still send a link manually.

## How automatic capture works

1. The extension checks the download's status, file type and hosts. It briefly pauses eligible transfers.
2. It sends the final file link, suggested filename, size and type to Campfire through the Windows helper. Campfire checks the server response and destination.
3. If Campfire accepts the transfer, the extension cancels the browser copy. A canceled entry in your browser history is normal in this case.
4. If the check fails, the extension asks the browser to resume. If a transfer fails after Campfire has taken over, retry in Campfire or start again on the website.

Some sites require cookies or generate files inside the browser. Those downloads stay there. The extension skips private windows, other extensions' downloads, scripts and common executable formats.

## After closing Campfire

Open **Settings → Transfer settings → Edit** and enable **Remember browser downloads** to keep unfinished browser downloads across restarts. Windows encrypts saved links for this account. Campfire checks each link again before resuming. Expired links require a fresh download from the website. With the switch off, unfinished browser links are forgotten when you quit.

## Why the extension requests permissions

| Permission | Purpose |
| --- | --- |
| Downloads | Detect transfers, inspect file details and pause, resume or cancel the browser copy during automatic handoff. |
| Native messaging | Connect to the Campfire helper installed on this Windows account. |
| Storage | Remember the capture switch and excluded domains in this browser profile. |
| Context menus | Add **Download with Campfire** to the right-click menu for web links. |

The extension requests no permission to read website contents or browser cookies. It keeps no list of sent file URLs. Your browser maintains its own download history.
