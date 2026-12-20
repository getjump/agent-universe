# Agent Universe

A 3D year in review of your coding agents, made from the logs that are already on your computer. Every agent is a planet, its models are moons, its sessions are stones in the belt.

![The tour with invented data](https://raw.githubusercontent.com/getjump/agent-universe/media/tour.webp)

```bash
npx github:getjump/agent-universe
```

It reads the logs, builds a page and opens it in your browser. Node.js 22.15 or newer is the only requirement. To look at it with invented data first, add `--demo`.

## Let your agent dig

The best findings are the ones nobody programmed. When the page is open, the command offers to hand the terminal to one of the coding agents you have installed:

```text
Let a coding agent look for funnier patterns and make pages of them? It uses your own account.
  1  Claude Code
  2  Codex
  3  OpenCode
  t  another one, print the text to paste
Number, t, or Enter to skip:
```

The agent gets a [guide](skills/agent-universe/SKILL.md): how to query the collected data, what usually turns out funny, how to add a finding and how to make a page of its own with charts. You see everything it does, and it asks for permissions as usual. At the end it opens the result in your browser.

To go straight there, pick the agent and give it your own question:

```bash
npx github:getjump/agent-universe ask --with codex "compare my weekends with my weekdays"
```

It can start Claude Code, Codex, OpenCode, omp, Pi, Antigravity CLI, Hermes, Command Code, Gemini CLI, Qwen Code, GitHub Copilot CLI, Cursor CLI, Factory Droid, Kilo CLI, Cline CLI, Augment Code, Junie, Mistral Vibe and Goose. For any other agent paste this:

```text
Run `npx -y github:getjump/agent-universe guide` and follow it. Look for funny patterns
in my coding agent logs, make pages for the best ones and open the result in my browser.
```

To keep the guide as a skill: `npx skills add getjump/agent-universe`

## What you get

- A tour in 3D: your agents, the model of the year, the busiest day, the oddest findings.
- A report below it: agents, models, subscriptions, a map of the year, hours and weekdays.
- About 20 detectors that speak up only when they find something. Examples: the longest run without a pause, how many agents worked at once, hours between a model's release and your first try, how often you were "absolutely right", in 32 languages.
- Cards to share: every screen of the tour and every finding as 4:5, 9:16 or 16:9, with save, copy and share.
- Posters: the whole year, any section or any page your agent made as one tall picture. They look the same from a phone and from a wide screen.

<p align="center">
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/card-agent.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/card-agent.webp" width="32%" alt="Card of one agent"></a>
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/card-day.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/card-day.webp" width="32%" alt="Card of the busiest day"></a>
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/card-year.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/card-year.webp" width="32%" alt="Card of the year"></a>
</p>

The same for posters, cut at the bottom here:

<p align="center">
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-year.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-year.webp" width="32%" alt="Poster of the year"></a>
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-finds.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-finds.webp" width="32%" alt="Poster of the findings"></a>
  <a href="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-days.webp"><img src="https://raw.githubusercontent.com/getjump/agent-universe/media/poster-days.webp" width="32%" alt="Poster of the year by day"></a>
</p>

The card and the poster of the year show no project names and no payments.

## A video on the beat

```bash
npx github:getjump/agent-universe video
```

27 seconds, 9:16, for Reels, Shorts or TikTok: the year speeds up month by month until the drop, then every beat brings the next model, agent or finding. At the end all your models roll by as the cast. No project names, no payments.

- Save it with the music it comes with, or without sound to add a song from the library of Instagram or TikTok.
- Or give it your own audio file. The page finds the tempo and the drop, and moves every cut to them. The file stays on your computer.

The browser draws and encodes the MP4 itself, so nothing needs to be installed. Saving both versions took 20 seconds on an M4 Pro. It is checked in Chrome on macOS. A browser that cannot encode the video or the sound says so on the page.

## Your language

The page ships in English and Russian. For any other language ask your agent:

```bash
npx github:getjump/agent-universe ask "translate the page into Polish"
```

It translates one JSON file, `lang check` finds what is missing or broken, and the page switches to the new language together with its numbers, dates, plural forms and writing direction. Good translations are welcome as pull requests to [`web/lang`](web/lang).

## Agents

| Checked on real logs | Written from the log format, tested on invented samples |
| --- | --- |
| Claude Code, Codex, OpenCode, Pi, omp, Antigravity CLI, Hermes, Command Code | Gemini CLI, Qwen Code, GitHub Copilot CLI, Crush, Goose, Cline, Roo Code, Kilo Code, Kilo CLI, Amp, Factory Droid, Kimi CLI, Mistral Vibe, Zed, Augment Code, Codebuff, Junie, Mux, OpenClaw, Grok Build, MiMo Code, Antigravity IDE, Senpi, gajae-code, Kimchi |

Cursor keeps no token counts on your computer, so it gets a planet without numbers. Conductor runs are counted under the agent that did the work.

`agent-universe agents` shows what was found on your computer. If an agent from the right column shows wrong numbers, please open an issue. A new agent is one small file, see [`src/adapters`](src/adapters/README.md).

Something else entirely? If [tokscale](https://github.com/junhoyeo/tokscale) reads it, put the JSON from `tokscale graph --output` into `~/.agent-universe/import/`.

## Where it could be cheaper

The page takes the tokens you used this year and prices them again in two ways, each with its own sum. Both ways belong to other tools of mine, which then do it for real:

- [modelfit](https://github.com/getjump/modelfit) picks a model for each agent role by benchmarks, price and speed, and shows what is cheaper without being worse. It knows the settings of omp and OpenCode. The page counts their tokens on cheaper models that are level on average over at least three coding benchmarks and at most 15% behind on any of them: once with the models that existed on that day, once with the models of today.
- [cheaproute](https://github.com/getjump/cheaproute) sends each OpenRouter model to the provider that is cheapest for your share of cache reads, and keeps the session there. It works in OpenCode, omp and Hermes Agent. The page counts your OpenRouter tokens at that provider, but only for requests whose price has not changed since, so a price cut never looks like a saving.

The number of tokens stays the same and the prices are from the day in [`src/savings.json`](src/savings.json), so both sums are estimates. If you use neither omp nor OpenCode, only subagents are compared.

And two for running agents: [airbag](https://github.com/getjump/airbag), a sandbox where an agent works without prompts and you review the result once, and [omp-session-presets](https://github.com/getjump/omp-session-presets), model presets for omp sessions.

`"tips": false` in the settings hides this section of the page.

## Privacy

- Logs are opened read-only. Prompts, answers, code and credentials are not stored. The local database keeps token counts, costs, model and provider names, times, tool names, session ids, working folders and the paths of the log files. On macOS and Linux other accounts on the computer cannot open it.
- Nothing is uploaded. The tool makes no network requests. The page loads three.js from jsDelivr and fonts from Google Fonts, so they see your IP address, but not your data. three.js is checked against a saved hash, and the browser blocks requests from the page to any other address.
- If you start a coding agent on it, the query results that the agent reads go to its model provider, as in any other task.
- The page is a plain HTML file in `~/.agent-universe/site`. It contains your totals for each day, the hours you work, your agents, models and providers, the cost at API prices, and the subscriptions and notes from your settings. It has no folder names, and it names only the tools that agents ship with, not your connectors. Share it only if you want to.

## How it counts

- Tokens are fresh input, cache reads, cache writes and output together. Most of them are usually cache reads.
- Every response counts once. Logs repeat lines, and forked sessions copy their history, so summing raw log lines gives too much.
- API prices come from a saved copy of the OpenRouter catalog. If an agent logged its own cost, that number is used.
- Claude Code deletes detailed logs after 30 days. Older days come from its own daily counter and are marked as an estimate. To keep more, raise `cleanupPeriodDays` in the settings of Claude Code.

## Settings

`~/.agent-universe/config.json`, all fields are optional:

```json
{
  "lang": "en",
  "plans": [
    {
      "name": "Claude Max",
      "match": { "channel": "claude" },
      "paid": [{ "from": "2026-03-01", "to": "2026-12-31", "usd": 1000 }]
    }
  ],
  "roots": { "claude-code": ["/backup/old-laptop/.claude/projects"] },
  "notes": ["March logs were lost."]
}
```

`plans` adds the subscriptions section: what you paid next to what the same tokens cost at API prices. `match` takes `channel`, `agent` or `provider`, and `agent-universe data` prints the ids. `"ask": false` stops the offer to start an agent.

<details>
<summary>Commands</summary>

```text
agent-universe                 read the logs, build the page, open it in the browser
agent-universe --demo          the same page with invented data
agent-universe scan            read new logs
agent-universe data            totals and findings as JSON
agent-universe insights        findings as text
agent-universe query "SELECT"  read-only SQL over the collected events
agent-universe schema          tables and functions for query
agent-universe count "..."     how many answers say these words, in any language
agent-universe add-insight     put your own finding on the page
agent-universe page new <name> create an extra page
agent-universe lang            languages: new, check, use
agent-universe serve           give the page a local link
agent-universe ask [task]      start one of your coding agents on it
agent-universe guide           instructions for a coding agent
agent-universe agents          supported agents and what was found here

--with claude  --year 2026  --lang en  --out <folder>  --no-open  --no-scan  --port 4747  --host 127.0.0.1
```

</details>

## Related

- [tokscale](https://github.com/junhoyeo/tokscale) and [ccusage](https://github.com/ccusage/ccusage) are better for daily token and cost tracking. Tokscale's source was also a reference for several log formats here.
- The idea of a year as a small universe comes from [OpenRouter Universe](https://openrouter.ai/universe).

MIT license
