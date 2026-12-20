# Agent Universe

A command line tool that reads local logs of coding agents and builds a 3D page. Node.js 22.15+, ES modules, no npm dependencies, no build step.

If the user wants their own statistics, follow `skills/agent-universe/SKILL.md`. The rest of this file is for changing the code.

## Map

- `bin/agent-universe.js`, `src/cli.js`: commands
- `src/adapters/`: one file per agent family. The contract is in `src/adapters/README.md`
- `src/scan.js`, `src/worker.js`, `src/store.js`: incremental reading into `~/.agent-universe/events.db`
- `src/aggregate.js`, `src/insights.js`, `src/models.js`, `src/clock.js`: totals, findings, model names and prices, local time
- `src/savings.js`, `src/savings.json`: what the same tokens would cost with modelfit and with cheaproute. `scripts/savings.mjs` makes the table from checkouts of both tools. Both sides of a comparison use prices of the same date, otherwise a price cut looks like a saving
- `src/build.js`, `web/`: the page. `/*@include file*/` pulls in files from `web/`
- `src/lang.js`, `web/lang/*.json`, `web/i18n.js`: languages, plural forms, number and date formats
- `src/ask.js`: finds installed agents and starts one with a request. Never add a flag that skips an agent's permission questions
- `web/poster.js`: paints a part of the page on a canvas. `web/card.js`: fixed-size cards and the save dialog
- `web/video.html`: the video page. `web/film.js` draws any moment of the film from its beat alone, so playing, saving and other songs share one timeline. `web/music.js`: the own track and the beat finder. `web/mp4.js`: encoding and the MP4 file
- `src/demo.js`: invented data for screenshots and tests

## Rules

- `npm test` must pass. An adapter change needs a test with a small invented fixture.
- Adapters never read or store prompt text, code or credentials. They open logs read-only.
- A token is counted once: the same response in two files must get the same `key`.
- Never commit real logs, real totals or screenshots of real data. Use `--demo`.
- Pictures of the README live on the branch `media`, so that `npx` does not download them.
- All words of the page live in `web/lang/en.json` and `web/lang/ru.json`, findings included. A new text goes into both. Another file in that folder is another language: `agent-universe lang check <code>` must be clean.
- Punctuation in texts is plain ASCII.
