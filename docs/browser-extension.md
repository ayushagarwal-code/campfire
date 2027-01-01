# Campfire for Windows

Send direct downloads from Chrome or Edge to Campfire, the Windows app that turns file progress into a little animated campsite.

[Install the app](https://github.com/ayushagarwal-code/campfire/releases/latest/download/Campfire-Setup-x64.exe) · [Set up the extension](../README.md#connect-chrome-or-microsoft-edge) · [Privacy](../PRIVACY.md)

## Download from the browser, follow along on your desktop

Click a supported download link as usual. Campfire opens in mini mode if needed and saves the file to your chosen folder. Keep the campsite in the corner while you work, or expand it to see your progress, pause a transfer and find completed files in Explorer.

You stay in control. Switch off **Capture downloads** to let your browser handle everything again. **Check connection** tells you which version of Campfire is listening on this PC.

## How a download changes hands

1. The extension checks the new download's status and briefly pauses an eligible transfer.
2. It sends the final file link, suggested filename, size and type to the app on this PC through the Windows helper. Campfire makes its own request and checks the response and destination.
3. If Campfire can take the file, it accepts the transfer and the browser cancels its copy. This may leave a canceled entry in the browser's download history.
4. If the check fails, the extension asks the browser to resume. If a transfer fails after Campfire has taken over, retry in Campfire or start again on the website.

Some sites require cookies or generate files inside the browser. Those downloads stay there. The extension also skips private windows, other extensions' downloads, scripts and common executable formats.

## After closing Campfire

In v0.3.0, open **Settings → Transfer settings → Edit** and enable **Remember browser downloads** to keep unfinished browser downloads across restarts. Windows encrypts the saved links for this account. Campfire checks each link again before resuming. Expired links need to be downloaded again from the website. With the switch off, unfinished browser links are forgotten when you quit.

## Why the extension requests permissions

| Permission | Purpose |
| --- | --- |
| Downloads | Detect new transfers, inspect file details and pause, resume or cancel the browser copy during handoff. |
| Native messaging | Connect to the Campfire helper installed on this Windows account. |
| Storage | Remember whether you enabled capture for this browser profile. |

The extension requests no permission to read website contents or browser cookies. It ships with the Windows installer and needs to be enabled separately in each profile.
