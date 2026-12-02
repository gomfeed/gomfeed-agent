# Gomfeed agent

[Tiếng Việt](README.vi.md)

The Gomfeed agent runs on your own computer. It takes jobs from the Gomfeed hub you enrolled it with and runs them in Chrome, in a separate Chrome profile it keeps for each of its profiles. This repository holds the code that runs on your machine, so you can read it and check that a downloaded release was built from it.

The easiest way in is the Gomfeed app (`apps/desktop`): download [`Gomfeed-universal.dmg`](https://github.com/gomfeed/gomfeed-agent/releases/latest/download/Gomfeed-universal.dmg) for macOS 13 or later or [`Gomfeed-Setup-x64.exe`](https://github.com/gomfeed/gomfeed-agent/releases/latest/download/Gomfeed-Setup-x64.exe) for Windows 10 and 11. It installs the agent, walks you through setup in a window and stays in the menu bar or tray. It is not signed with an Apple or Microsoft certificate yet, so the first open asks once: on macOS, System Settings → Privacy & Security → Open Anyway; on Windows, More info → Run anyway. Its files are listed in the release's `SHA256SUMS.txt` like the others.

To install from a terminal instead:

```sh
curl -fsSL https://gomfeed.com/install.sh | sh          # macOS
brew install gomfeed/tap/gomfeed                        # macOS, Homebrew
```

```powershell
irm https://gomfeed.com/install.ps1 | iex               # Windows PowerShell
```

Then run `gomfeed setup`: it logs this computer in through the browser, opens the agent's Chrome profile for you to log in to the networks, checks everything and starts the agent in the background. The install scripts are in [`packaging/install/`](packaging/install/); they install for your user only, without sudo or administrator rights, and check the download against `SHA256SUMS.txt`. To uninstall: `curl -fsSL https://gomfeed.com/install.sh | sh -s -- --uninstall`, `$env:GOMFEED_UNINSTALL=1; irm https://gomfeed.com/install.ps1 | iex`, or `gomfeed daemon remove` then `brew uninstall gomfeed`. Your login, profiles and logs are kept; delete the `gomfeed-agent` folder the script names to remove them too.

## Your data

- Your social network logins stay on your computer. You log in to each network once, in the window `gomfeed profile open <name>` opens; the agent works in that Chrome profile and never sends its passwords or cookies to the hub. It opens Chrome for a job and closes only the window it opened.
- Nothing is posted from your accounts until you turn posting on with `gomfeed writes on` on this machine.
- The agent talks only to the hub you enrolled it with, and installs only updates signed with the project's key.

## Checking a download

Every release on the [Releases page](https://github.com/gomfeed/gomfeed-agent/releases) has the install archives (`gomfeed-<version>-darwin-arm64.tar.gz`, `gomfeed-<version>-darwin-x64.tar.gz`, `gomfeed-<version>-win32-x64.zip`), a `SHA256SUMS.txt` file, and a build attestation made by GitHub Actions in this repository.

1. Compare the checksum:

   ```sh
   shasum -a 256 -c SHA256SUMS.txt --ignore-missing     # macOS
   sha256sum -c SHA256SUMS.txt --ignore-missing         # Linux
   ```

   On Windows: `Get-FileHash .\gomfeed-<version>-win32-x64.zip` and compare it with the line in `SHA256SUMS.txt`.

2. Check that the file was built by this repository's release workflow, from the release tag `v<version>`:

   ```sh
   gh attestation verify gomfeed-<version>-darwin-arm64.tar.gz \
     --repo gomfeed/gomfeed-agent \
     --signer-workflow gomfeed/gomfeed-agent/.github/workflows/release-agent.yml \
     --source-ref refs/tags/v<version>
   ```

   Test builds are attested too, but they never come from a tag, so `--source-ref` refuses them.

3. Updates are checked by the agent itself: every release index and version is signed with an ed25519 key, and the agent and launcher only accept keys pinned in [`apps/agent/release/manifest-public-keys.txt`](apps/agent/release/manifest-public-keys.txt). To check a downloaded release index by hand:

   ```sh
   node apps/agent/scripts/release-manifest.ts verify --in index.json --sig index.json.sig
   ```

## License, in plain words

This code is under the [Functional Source License 1.1, Apache 2.0 future license](LICENSE) (FSL-1.1-ALv2). In short:

- You may read it, change it, build it and run it, including inside your company.
- You may not use it to offer a product or service that competes with Gomfeed.
- Two years after each version is released, that version also becomes available under the Apache License 2.0.

This summary is not the license. The text in [LICENSE](LICENSE) is what applies. The Gomfeed name and logo are not licensed; see [TRADEMARKS.md](TRADEMARKS.md).

## Contributing and security

Issues are welcome. Pull requests are not accepted for now; see [CONTRIBUTING.md](CONTRIBUTING.md). Report a vulnerability privately as described in [SECURITY.md](SECURITY.md).

This repository is published from the Gomfeed monorepo, which is the source of truth. Commits here are made by a sync, not by hand.
