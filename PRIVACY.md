# Campfire privacy

This page describes the Campfire v0.3.0 desktop app and its bundled Chrome and Edge extension.

## Downloads

Campfire contacts the server hosting a file when you give it a link. With browser capture enabled, it also sends a separate request to check whether it can take over an eligible download. The server can see your IP address, the requested URL and ordinary request details. This check can use some bandwidth even if the browser finishes the download itself.

The extension sends the final download URL, suggested filename, reported size and file type to the local Windows app through its native helper. It does not send browser cookies, browsing history or page contents. A URL may itself include a temporary access token. By default, automatically captured URLs stay in memory for the current session. Enabling **Transfer settings → Remember browser downloads** saves unfinished browser links and capture details encrypted for the current Windows account. Other software running as you may be able to decrypt them. Turning the option off removes these links from the next saved history. Backups can still contain earlier data.

Campfire may make several requests to the same server to download parts of a file, retry after a temporary failure or resume a saved download when the app starts.

## What stays on your PC

- **Files** stay in your chosen download folder. Removing a completed entry from the app leaves the file on disk. Unfinished downloads can leave temporary `.campfire-*.part` files here. Their contents are not encrypted by Campfire.
- **History and preferences** live in `%APPDATA%\Campfire`. The file `campfire.json` stores the folder choice, update preference, marshmallow count, completed paths and download details. Manually added links remain in plain text until the download completes or you remove its entry. They may contain access tokens. For resumable files, the history also stores file identifiers, byte offsets and checksums. Sound and motion choices use the app's local storage.
- **Backups** include `campfire.json.before-update`, copied before an in-app update. Treat this file as private too. A backup may contain earlier history after you clear the current list.
- **Browser settings** include the capture switch, stored in the browser profile. Your browser maintains its own download history, which may include canceled entries after handoff.

## Updates and controls

Campfire contacts GitHub to check for new releases at launch and daily while open. Manual checks and update downloads also contact GitHub. The app does not send your download list to GitHub or collect analytics.

Use the extension's **Capture downloads** switch to pause browser integration, or remove the extension. Use **Settings** in the desktop app to turn off automatic update checks or startup at sign-in.

To remove the desktop profile, close Campfire and back up any data you want to keep before deleting the profile folder. If you chose a download folder inside the profile, move those files first. Delete downloaded files separately in Explorer. Remove the extension and clear browser history separately if desired.

[Back to Campfire](README.md)
