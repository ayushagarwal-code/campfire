# Campfire privacy

This page describes the Campfire v1.0.0 desktop app and its bundled Chrome and Edge extension.

## Downloads

Campfire contacts the server hosting a file when you give it a link. With browser capture enabled, it also sends a separate request to check whether it can take over an eligible download. The server can see your IP address, the requested URL and ordinary request details. This check can use some bandwidth even if the browser finishes the download itself.

For automatic capture, the extension sends the final download URL, suggested filename, reported size and file type to the local Windows app through its native helper. Choosing **Download with Campfire** or sending a link from the popup passes that link through the same helper, even with automatic capture off. It does not send browser cookies, browsing history or page contents. A URL may itself include a temporary access token. By default, links sent by the extension stay in memory for the current session. Enabling **Transfer settings → Remember browser downloads** saves unfinished browser links and capture details encrypted for the current Windows account. Other software running as you may be able to decrypt them. Turning the option off removes these links from the next saved history. Backups can still contain earlier data.

Campfire reads imported text files locally and checks duplicates on your PC. Scheduled downloads can start in the background while Campfire is in the tray, or when you reopen it after a missed start time. Campfire may make several requests to the same server to download parts of a file, retry after a temporary failure or resume a saved download when the app starts.

## What stays on your PC

- **Files** stay in your chosen download folder. Removing a completed entry from the app leaves the file on disk. Unfinished downloads can leave temporary `.campfire-*.part` files here. Their contents are not encrypted by Campfire.
- **History and preferences** live in `%APPDATA%\Campfire`. The local SQLite database `campfire.sqlite` and its recovery copy `campfire.json` store your folder, sorting, tray and update preferences, completed paths, scheduled times and download details. Campfire uses Windows protection for links added in the desktop app, including imported and scheduled links, when available. When protection is unavailable, manual links can be stored in plain text. Links may contain access tokens. Earlier backups may also contain plain text. Treat the profile folder as private. For resumable files, the history also stores file identifiers, byte offsets and checksums. Sound and motion choices use the app's local storage.
- **Download alerts** are optional. The desktop app sends Windows a count and a prompt to open Campfire. The alert omits filenames, paths and links.
- **Your campsite** stores your marshmallow balance, unlocked companions, selected weather and aggregate download statistics in the same profile. Achievements use these local totals. Clearing the download list retains these records. Weather changes use the local clock and require no location access or weather service.
- **Backups** include `campfire.json.before-update`, copied before an in-app update. If Campfire detects database corruption it can preserve the damaged database under a dated name and recover from the last readable copy. Treat these files as private too. A backup may contain earlier history after you clear the current list.
- **Browser settings** include the capture switch and any excluded download domains, stored in the browser profile. The extension keeps no list of sent links. Your browser maintains its own download history, which may include canceled entries after handoff.

## Updates and controls

Campfire contacts GitHub to check for new releases at launch and daily while open. Manual checks and update downloads also contact GitHub. The app does not send your download list to GitHub or collect analytics.

Use the extension's **Capture downloads** switch to pause automatic capture, or remove the extension. Use **Settings** in the desktop app to turn off automatic update checks or startup at sign-in.

To remove the desktop profile, choose **Quit Campfire** from the Windows tray menu and back up any data you want to keep before deleting the profile folder. If you chose a download folder inside the profile, move those files first. Delete downloaded files separately in Explorer. Remove the extension and clear browser history separately if desired.

[Back to Campfire](README.md)
