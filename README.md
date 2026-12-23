# nightshift-sentinel

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=lichang19980428-dotcom_nightshift-sentinel&metric=alert_status)](https://sonarcloud.io/summary/overall?id=lichang19980428-dotcom_nightshift-sentinel)

**Demo video (2:51):** [Watch / download demo.mp4](https://github.com/lichang19980428-dotcom/nightshift-sentinel/releases/download/demo-2026-12-23/demo.mp4) | [Release page](https://github.com/lichang19980428-dotcom/nightshift-sentinel/releases/tag/demo-2026-12-23)

**SonarCloud:** [Project dashboard](https://sonarcloud.io/summary/overall?id=lichang19980428-dotcom_nightshift-sentinel) - Quality Gate **Passed** (0 bugs, 0 vulnerabilities, 0 code smells on `main`).

A two-agent night crew, built with **Tirion** (Sonar's coding agent) and
running on **Omega** (Future AGI), that looks after a real piece of code
while nobody is watching: the freight-rules library our forwarding desk
uses to judge over-width / over-height special-container cargo.

## The chore

`src/freight-rules.js` encodes the desk's container rules 鈥?inner
dimensions, OW/OH judgement, and box suggestion (over-height 鈫?open top,
over-width 鈫?flat rack, both 鈫?flat rack). If these rules drift or break,
quotes go wrong. The night crew keeps them honest:

- **Watcher** (patrol agent) 鈥?every round it runs the full test suite,
  checks that the README still matches the code's real exports, reviews
  dependency health (`npm outdated` / `npm audit`), and reads the
  SonarQube quality-gate status. Anything wrong becomes a work item in a
  persistent on-disk queue.
- **Fixer** (repair agent) 鈥?takes the oldest queued item, hands it to
  **Tirion** (`tirion --prompt`) for a small, reviewable fix, re-runs the
  tests, and only commits when everything is green again. If a fix
  cannot be verified, the change is rolled back and the item is marked
  for a human 鈥?the crew never fakes a repair.

Both agents save their progress to disk after every step
(`state/checkpoint.json`, `state/queue.json`, plus Omega's own durable
state in `.omega/`). Kill the process mid-round 鈥?pull the plug 鈥?and on
restart it resumes from the last saved step instead of starting over.
Every step is written to a timestamped log in `runs/`.

In the morning, `npm run report` turns the night's log into a morning
report: what was checked, what was fixed, what is still open, and what
needs a human.

## Setup

```sh
npm install
cp .env.example .env   # defaults point at a local Ollama model
```

The agents talk to an OpenAI-compatible endpoint. The default is a free
local model served by [Ollama](https://ollama.com):

```sh
ollama pull qwen2.5-coder:7b
ollama serve
```

## Run the night shift

```sh
npm run shift
```

Leave it running. Rounds repeat every `ROUND_INTERVAL_MINUTES`
(default 10) until you stop it. Start it again and it picks up where it
left off.

## Morning report

```sh
npm run report   # writes reports/morning-report-<date>.md
```

## API of the guarded library (`src/freight-rules.js`)

- `CONTAINERS` 鈥?inner dimensions / height limits per container type
- `PAYLOAD_HINT_T` 鈥?advisory payload hints per container type
- `ISO_OUTER_WIDTH_M` 鈥?the 2.438 m ISO outer width
- `parseDims(text)` 鈥?parse inquiry dimension strings (m or mm)
- `isOverWidth(widthM)` 鈥?width over 2.438 m
- `isOverHeight(heightM, containerType)` 鈥?height over the box's inner height
- `suggestBox(cargo)` 鈥?pick a box family and flag OW/OH
- `checkCargo(cargo, containerType)` 鈥?validate cargo against a chosen box

## Layout

- `src/freight-rules.js` 鈥?the guarded library
- `src/watcher.js` 鈥?patrol checks (tests, docs drift, deps, Sonar)
- `src/fixer.js` 鈥?repair hand-off to Tirion, verify, commit or roll back
- `src/shift.js` 鈥?the durable night-shift loop (Omega agents + checkpoints)
- `src/report.js` 鈥?morning report generator
- `runs/` 鈥?timestamped run logs (the 6-hour evidence)
- `state/` 鈥?checkpoint + work queue (runtime, git-ignored)
