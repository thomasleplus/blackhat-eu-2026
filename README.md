# Black Hat EU 2026 Planner

> [!WARNING]
> **Use at your own risk.** This app was coded with AI. It comes with no guarantee of any kind: it may not work, the
> schedule may be inaccurate or incomplete, and your picks and notes may be lost. Always check the official schedule.

Personal, offline-capable planner for the Black Hat Europe 2026 Briefings (9–10 December 2026, ExCeL London).

**Open the app: <https://thomasleplus.github.io/blackhat-eu-2026/>**

- Day timelines grouped by time slot, with Must / Maybe / Skip picks and private notes
- "My picks" view with gaps and overlapping Musts flagged, plus a Now / Next banner
- Search and track filter
- Venue floor plan with a room directory: what is on now and next in each room, and your picks there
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
| `data/floor-plan.png`                     | Official venue floor plan, saved by hand (optional: the Map view works without it)      |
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

To refresh the schedule, open `https://www.blackhat.com/europe/briefings/schedule/sessions.json` in a browser,
save it as `raw/sessions.json`, and run the build script. Keynotes are added by hand in `build_data.py`; their
times come from a third-party listing and are flagged as unconfirmed in the app.

To add or update the floor plan, save the official venue map as a PNG at `data/floor-plan.png`. If it only comes as
a PDF, export the relevant page to PNG first (the Content Security Policy does not allow embedding PDFs). The
service worker caches it when it is present, so no change to `sw.js` is needed.

Add `?now=2026-12-09T11:30` to the URL to freeze the clock (London time) and check the Now / Next banner.

## Deploy

GitHub Pages, "Deploy from a branch", branch `main`, folder `/`. The service worker serves cached files first and
refreshes them in the background, so a new deploy shows up on the second load. After changing the list of files,
update `FILES` in `sw.js` and bump `CACHE`.

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## Security

Please read [SECURITY.md](SECURITY.md) for details on our security policy and how to report security vulnerabilities.

## Code of Conduct

Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for details on our code of conduct.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file.
