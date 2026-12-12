# Black Hat EU 2026 Planner

[![NPM](https://github.com/thomasleplus/blackhat-eu-2026/actions/workflows/npm.yml/badge.svg?branch=main)](https://github.com/thomasleplus/blackhat-eu-2026/actions?query=workflow:"NPM"+branch:main)

> [!WARNING]
> **Use at your own risk.** This app was coded with AI. It comes with no guarantee of any kind: it may not work, the
> schedule may be inaccurate or incomplete, and your picks and notes may be lost. Always check the official schedule.

Personal, offline-capable planner for the
[Black Hat Europe 2026 Briefings](https://www.blackhat.com/eu-26/briefings/schedule/) (9–10 December 2026,
ExCeL London).

**Open the app: <https://thomasleplus.github.io/blackhat-eu-2026/>**

- Day timelines grouped by time slot, with Must / Maybe / Skip picks and private notes
- "My picks" view with gaps and overlapping Musts flagged, plus a Now / Next banner
- Search and track filter
- Room directory: what is on now and next in each room, and your picks there
- Generic `.ics` export (with optional reminders) to open in any calendar app
- Backup file or `#import=` link to move picks between devices
- Installable on Android and usable offline

## Privacy

Picks and notes are stored only in the browser's `localStorage`. The app has no backend, no analytics,
no third-party code and no third-party requests; a Content Security Policy restricts it to its own origin.
The repository contains only public schedule data.

## Layout

| Path                                      | Purpose                                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `index.html`, `app.css`, `js/`            | The app (vanilla ES modules, no dependencies, no build step)                            |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and installation                                                        |
| `data/sessions.json`                      | Schedule data, generated                                                                |
| `scripts/build_data.py`                   | Builds `data/sessions.json` from pages saved from blackhat.com into `raw/` (gitignored) |
| `scripts/make_icons.py`                   | Draws the icons (standard library only)                                                 |
| `tests/`                                  | Unit tests for the schedule, storage and `.ics` logic                                   |

## Commands

```sh
node --test tests/*.test.js     # run the tests
python3 scripts/build_data.py   # rebuild data/sessions.json after saving raw/sessions.json
python3 scripts/make_icons.py   # redraw the icons
python3 -m http.server 8026     # serve locally on http://localhost:8026
```

To refresh the schedule, open `https://www.blackhat.com/eu-26/briefings/schedule/sessions.json` in a browser,
save it as `raw/sessions.json`, and run the build script. Keynotes are added by hand in `build_data.py`; their
times come from a third-party listing and are flagged as unconfirmed in the app.

Add `?now=2026-12-09T11:30` to the URL to freeze the clock (London time) and check the Now / Next banner.

## Deploy

GitHub Pages, "Deploy from a branch", branch `main`, folder `/`. The service worker serves cached files first and
refreshes them in the background, so a new deploy shows up on the second load. After changing the list of files,
update `FILES` in `sw.js` and bump `CACHE`.

## Before archiving

1. Run the lint workflow (`super-linter.yml`) once from the Actions tab: it only runs by hand. Or run Super-Linter
   locally with Docker, adding the rest of the workflow's `env` block (all but the tokens) as more `-e` flags:

   ```sh
   docker run --rm -v "$PWD":/tmp/lint -e RUN_LOCAL=true -e DEFAULT_BRANCH=main -e LINTER_RULES_PATH=. \
     -e FILTER_REGEX_EXCLUDE='(data/sessions\.json)$' -e VALIDATE_GIT_COMMITLINT=false \
     ghcr.io/super-linter/super-linter:v9.0.0
   ```

2. Disable Actions in the repository settings (Settings, Actions, General).
3. Archive the repository (Settings, General, Danger Zone).

## Starting a new conference from this repository

- Create the new repository as a copy or from a template, not as a fork: GitHub does not turn on Dependabot version
  updates for forks automatically.
- Committing `.github/dependabot.yml` starts a Dependabot check, which opens one `all-actions` PR for every outdated
  action (at least 7 days old). Read the release notes of major bumps. `automerge.yml` approves grouped PRs and turns
  on auto-merge, so review them before the checks pass.
- To update the actions before pushing instead: `pinact run --update --min-age 7`.
- For a read-only report of outdated dependencies: `npx renovate --platform=local`.
- For known CVEs in the pinned actions: `zizmor .github/workflows` with a GitHub token (`GH_TOKEN`), which turns on
  its `known-vulnerable-actions` audit.
- No tool tracks these, so check them by hand:
  - The Super-Linter image tag, and anything else pulled inside actions
  - `node-version` in `npm.yml`, against the [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
  - The schema versions in `.biome.json` and the other linter configurations
  - Whether each workflow is still needed

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## Security

Please read [SECURITY.md](SECURITY.md) for details on our security policy and how to report security vulnerabilities.

## Code of Conduct

Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for details on our code of conduct.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file.
