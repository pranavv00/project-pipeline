# Research collectors

The lock targets CPython 3.15 on Apple Silicon, macOS 15 or later. Install with
`pnpm studio collectors install`. It uses the existing FFmpeg, ffprobe and
Homebrew whisper-cli. The installer places the venv, Chromium headless shell
and multilingual small model under the ignored `.studio/collectors/` directory.
The installer also builds the optional on-device Vision helper with Swift.
Without it the watcher reports zero measured frames and unknown visual and
caption categories. Speech timing and cuts remain available.
Use `pnpm studio collectors status` to see the switches, last result and cooldown.
`python3 -I collectors/speech-smoke.py` checks the local Lekha and Samantha voices.

Both gates default off. Set only the desired switches on the brand profile, for example
`"collectors": {"video": true}`. Also set
`COLLECTORS_ENABLED=true` in the calling environment. Smoke tests use the same
switches and quota as research. `pnpm studio collectors test --brand demo`
reports the Instagram login wall and checks a space query on X, Microsoft on LinkedIn and one
short YouTube video. `--url https://www.youtube.com/watch?v=jNQXAC9IVRw`
selects a single video job. Smoke output contains counts and format only.
Switch off the master gate after testing. Keep the default fixture sources
for offline research. Live collection requires `SOURCES_MODE=live` and a fresh
research day. The CLI runs public video analysis after the research run,
using the day's live polls. Replays only refresh the displayed counters.

On 2026-12-21 logged-out YouTube Shorts fetching worked intermittently.
The media host returned HTTP 403 three times before a ranged request succeeded
with HTTP 206. A media refusal now stops the batch and pauses video jobs for
15 minutes. No other public video host was verified.

Instagram account and hashtag collection is disabled even with both switches
on. On NASA and NatGeo the public HTML returned 200 but the logged-out GraphQL
request returned 401 with `require_login: true`. There is no Instagram login
path. The official adapter is separate.
For X use `sources.xAccountIds` and `sources.queries`. For LinkedIn set
`sources.linkedinCompanies` to company slugs. X and LinkedIn each need a
different private file, as described in `.env.example`. Use an entirely
separate disposable research account and browser profile. A file's ownership
and permissions cannot establish whose session it contains. Never supply
a publishing session. Never export a full personal browser cookie jar.
The X worker disables telemetry before importing twscrape. LinkedIn runs
as a standalone CLI with stealth disabled and a temporary browser context.

Per brand per UTC day the ledger reserves zero Instagram targets,
two X targets, one LinkedIn company and six video attempts. These are
job caps. X and video workers separately allow ten HTTP requests
each, spaced by 3–6 seconds. LinkedIn allows up to 45 routed requests
including page assets, with 3–6 seconds for LinkedIn and 0.4–0.8 seconds for
the static CDN. Site challenges stop the job and set a 24-hour cooldown.
The limits bound fan-out and exposure. No rate guarantees account safety.
The separate local processes have private working directories, an explicit
environment and time limits. This is not an OS filesystem or network sandbox.
Use a dedicated unprivileged host or user for stronger separation. A hard
host crash may leave job directories to remove before the next run.

## Release checks on 2026-12-21

The links below are the release pages used to resolve the tags. The licence
and build files were checked at the tags. The hashes in requirements.txt
identify the actual PyPI wheels, including transitive requirements. Only
binary wheels are accepted. No source build hooks are needed.

| Release | Tag commit | Licence and installation notes |
| --- | --- | --- |
| [Instaloader 4.16.1](https://github.com/instaloader/instaloader/releases/tag/v4.16.1) | 1edcfb49130506d222d53ea283ae94334f99252c | MIT, setuptools setup.py, browser cookie extra omitted |
| [twscrape 0.21.1](https://github.com/vladkens/twscrape/releases/tag/v0.21.1) | 840a475944e19d3bfccff1d4a5ec0e3a723b0c61 | MIT, Hatchling pyproject.toml. telemetry.py uses machine ID and PostHog unless disabled |
| [linkedin_scraper 3.1.4](https://github.com/joeyism/linkedin_scraper/releases/tag/v3.1.4) | 56d57fdb4f877bc0ad8517808ee8a0a5d7b69858 | GPLv3 LICENSE conflicts with Apache metadata in setup.py and pyproject.toml. Invoke only as a separate program |
| [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) | 86991dfea6bcfd83eb25c29579026f60460aed13 | Unlicense, Hatchling pyproject.toml. The wheel records the release commit's parent 0a046790f7f0bbf3b8e8e5d518ed3e1d4f7beb2e. JS runtimes and remote components disabled |
| [whisper.cpp 1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) | 96ec4d9823e9d0211944172da35f9f29134af990 | MIT. Existing local binary. Checked models/download-ggml-model.sh and pinned the Hugging Face revision and LFS SHA-256 in the installer |
| [PySceneDetect 0.7.4](https://github.com/Breakthrough/PySceneDetect/releases/tag/v0.7.4) | 714943f0d2bc736d46b478086ec77f7f582827cf | BSD-3-Clause, setuptools pyproject.toml, OpenCV backend |

These checks do not attest to every upstream line, compiled dependency or
the provenance of the preinstalled system tools.
