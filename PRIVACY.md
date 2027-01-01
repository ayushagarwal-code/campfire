# Campfire privacy

This page describes the Campfire v0.2.0 desktop app and its bundled Chrome and Edge extension.

## Downloads

Campfire contacts the server hosting a file when you give it a link. With browser capture enabled, it also sends a separate request to check whether it can take over an eligible download. The server can see your IP address, the requested URL and ordinary request details. This check can use some bandwidth even if the browser finishes the download itself.

The extension sends the final download URL, suggested filename, reported size and file type to the local Windows app through its native helper. It does not send browser cookies, browsing history or page contents. A URL may itself include a temporary access token. Campfire keeps automatically captured URLs in memory for the current session.

## What stays on your PC

- **Files** stay in your chosen download folder. Removing a completed entry from the app leaves the file on disk.
- **History and preferences** live in `%APPDATA%\Campfire`. The file `campfire.json` stores the folder choice, update preference, marshmallow count, completed paths and download details. Unfinished links added manually can include temporary access tokens so that you can retry them. Sound and motion choices use the app's local storage.
- **Backups** include `campfire.json.before-update`, copied before an in-app update. Treat this file as private too. A backup may contain earlier history after you clear the current list.
- **Browser settings** include the capture switch, stored in the browser profile. Your browser maintains its own download history, which may include canceled entries after handoff.

## Updates and controls

Campfire contacts GitHub to check for new releases at launch and daily while open. Manual checks and update downloads also contact GitHub. The app does not send your download list to GitHub or collect analytics.

Use the extension's **Capture downloads** switch to pause browser integration, or remove the extension. Use **Settings** in the desktop app to turn off automatic update checks or startup at sign-in.

To remove the desktop profile, close Campfire and back up any data you want to keep before deleting the profile folder. If you chose a download folder inside the profile, move those files first. Delete downloaded files separately in Explorer. Remove the extension and clear browser history separately if desired.

[Back to Campfire](README.md)
