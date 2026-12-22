# nightshift-sentinel

A two-agent night crew, built with **Tirion** (Sonar's coding agent) and
running on **Omega** (Future AGI), that looks after a real piece of code
while nobody is watching: the freight-rules library our forwarding desk
uses to judge over-width / over-height special-container cargo.

## The chore

`src/freight-rules.js` encodes the desk's container rules — inner
dimensions, OW/OH judgement, and box suggestion (over-height → open top,
over-width → flat rack, both → flat rack). If these rules drift or break,
quotes go wrong. The night crew keeps them honest:

- **Watcher** (patrol agent) — every round it runs the full test suite,
  checks that the README still matches the code's real exports, reviews
  dependency health (`npm outdated` / `npm audit`), and reads the
  SonarQube quality-gate status. Anything wrong becomes a work item in a
  persistent on-disk queue.
- **Fixer** (repair agent) — takes the oldest queued item, hands it to
  **Tirion** (`tirion --prompt`) for a small, reviewable fix, re-runs the
  tests, and only commits when everything is green again. If a fix
  cannot be verified, the change is rolled back and the item is marked
  for a human — the crew never fakes a repair.

Both agents save their progress to disk after every step
(`state/checkpoint.json`, `state/queue.json`, plus Omega's own durable
state in `.omega/`). Kill the process mid-round — pull the plug — and on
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

- `CONTAINERS` — inner dimensions / height limits per container type
- `PAYLOAD_HINT_T` — advisory payload hints per container type
- `ISO_OUTER_WIDTH_M` — the 2.438 m ISO outer width
- `parseDims(text)` — parse inquiry dimension strings (m or mm)
- `isOverWidth(widthM)` — width over 2.438 m
- `isOverHeight(heightM, containerType)` — height over the box's inner height
- `suggestBox(cargo)` — pick a box family and flag OW/OH
- `checkCargo(cargo, containerType)` — validate cargo against a chosen box

## Layout

- `src/freight-rules.js` — the guarded library
- `src/watcher.js` — patrol checks (tests, docs drift, deps, Sonar)
- `src/fixer.js` — repair hand-off to Tirion, verify, commit or roll back
- `src/shift.js` — the durable night-shift loop (Omega agents + checkpoints)
- `src/report.js` — morning report generator
- `runs/` — timestamped run logs (the 6-hour evidence)
- `state/` — checkpoint + work queue (runtime, git-ignored)
