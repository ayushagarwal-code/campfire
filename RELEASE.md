# Publishing Campfire for Windows

The [release workflow](.github/workflows/release.yml) builds stable version tags on Windows. A push to `main` alone does not release an update. The workflow excludes v0.1.0, v0.2.0, v0.3.0 and v0.5.0. These releases use separately verified, detached Campfire update signatures and have no Windows publisher certificate. All subsequent releases through this workflow require both Windows code signing and a matching Campfire update signature.

## One-time publisher setup

Use the repository's [Actions secrets and variables](https://github.com/ayushagarwal-code/campfire/settings/secrets/actions) or the [release environment](https://github.com/ayushagarwal-code/campfire/settings/environments). Limit who can push release tags. Protect the environment with required reviewers where available. Review all code on the tagged commit before giving it access to signing credentials.

### 1. Preserve the update key

Set **CAMPFIRE_UPDATE_KEY** as an Actions secret containing the complete original Ed25519 private PEM, including both boundary lines and the line breaks. Only its public half belongs in this repository at `desktop/update-key.pem`. You can also use an authorized GitHub CLI from a trusted computer.

```sh
gh secret set CAMPFIRE_UPDATE_KEY --repo ayushagarwal-code/campfire < /private/path/update-private.pem
```

Keep an encrypted offline backup. Never put this private key in source control, release assets, an issue or a chat. Existing installs will reject updates signed by a different key. To rotate keys, ship a transition build signed with the original key that introduces the new verification key before changing the signer. Losing the original key can require a manual reinstall.

### 2. Configure Windows Authenticode

Choose one provider. The workflow verifies the executable, the copy in the ZIP, and the installer before publishing.

**Microsoft Artifact Signing** requires a validated public-trust certificate profile and a service principal with the Certificate Profile Signer role scoped to that profile. Set these values in GitHub.

| Type | Names | Values |
| --- | --- | --- |
| Secrets | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | The service principal's tenant, client ID and secret |
| Variables | `AZURE_SIGNING_ENDPOINT` | Regional endpoint from the signing account, such as `https://eus.codesigning.azure.net/` |
| Variables | `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` | Signing account name and certificate profile name |
| Variable | `AZURE_SIGNING_PUBLISHER` | Exact certificate subject common name |

**Certificate file** works if your provider permits an exportable, publicly trusted Windows code-signing certificate. Leave `AZURE_SIGNING_ENDPOINT` unset. Store the Base64-encoded PFX with its private key as the secret `WIN_CSC_LINK` and the PFX password as `WIN_CSC_KEY_PASSWORD`. Keep the PFX outside the repository.

## Ship a stable update

1. On a clean, up-to-date `main`, run `npm ci`, `npm test` and `npm run smoke`. Preserve the product name, app ID, user data location and update public key. For schema changes, migrate prior profiles and test the migration with a disposable copy of real data.
2. Update the version in `extension/manifest.json` to the planned version. Keep the same extension key and native host registration. Commit the manifest, then use `npm version patch` to create the matching version commit and tag. For example, the next patch after 0.5.0 is `v0.5.1`. Push the commit, then the exact tag.

   ```sh
   git push origin main
   git push origin v0.5.1
   ```

3. Follow [Signed Windows release](https://github.com/ayushagarwal-code/campfire/actions/workflows/release.yml). Approve the environment if required. A fresh stable tag must match `package.json`. The workflow tests, packages, verifies Authenticode and timestamps, signs the version plus installer bytes, checks the signature, and publishes the GitHub release. If a step fails, fix the cause before retrying. Never substitute an unsigned release.
4. On a Windows test account running the previous version, save a test download and note the folder, reward count, startup and sound settings. Use **Settings → Check for updates**. Verify that a paused transfer blocks installation, then finish it and choose **Restart and update**. Check the version, file contents, history, schedules, marshmallow balance, companions, statistics, settings, profile backup and next sign-in. Reload the unpacked extension in Chrome or Edge and confirm its version. Set `INSTALLED_APP` to the path of the updated `Campfire.exe` and run `node scripts/productivity-smoke.cjs` to verify scheduling, folders and tray behavior.

## Update format

The app queries the latest stable release in `ayushagarwal-code/campfire`. It expects `Campfire-Setup-x64.exe` (at most 256 MiB) and `Campfire-Setup-x64.exe.sig`. The latter is a Base64 Ed25519 signature over the UTF-8 text `Campfire vX.Y.Z`, one LF byte, and the exact installer bytes. The optional ZIP is `Campfire-windows-x64.zip`. `SHA256SUMS.txt` covers both packages.

For local verification after packaging, `node scripts/sign-update.cjs /private/path/update-private.pem` signs the installer and checks the result against the embedded public key. Windows Authenticode independently establishes the publisher's identity. A detached update signature by itself cannot establish that identity for Windows.
