# Adapters

One file per agent family. Each file exports an array of adapters:

```js
export default [{
  id: 'gemini',                 // goes to events.agent
  name: 'Gemini CLI',           // shown on the page
  v: 1,                         // raise it when parsing changes: cached files are read again
  find: ctx => [],              // absolute paths of logs or databases
  *read(path, ctx) { yield {} } // events from one path
}]
```

An event is one model response:

| field | meaning |
|---|---|
| `key` | stable unique id, prefixed with the agent. The same response copied to another file must get the same key |
| `ts` | seconds since epoch (`ctx.epoch` accepts ISO strings, seconds, ms, us, ns) |
| `provider`, `model` | as the log names them |
| `inp` | fresh input tokens, WITHOUT cache reads and writes |
| `cr`, `cw` | cache read, cache write tokens |
| `out` | output tokens, WITH reasoning |
| `session` | session id. A subagent needs an id of its own |
| `sub` | 1 if a subagent produced it |
| `cost` | USD if the log states it, else leave it out |
| `project` | working directory, if the log has it |
| `tools` | `[[callId, toolName], ...]` for tool calls in this response |
| `est` | 1 if the numbers are estimated |
| `whole` | 1 if the event is the total of a whole session, not one response. It is left out of response counts |
| `aux` | 1 for short service calls the agent makes on its own |
| `right` | `ctx.says([...texts of the response])`, and `says: 1` next to `v`. It checks for "you're absolutely right" in the languages of `src/phrase.js`, or for the words of `agent-universe count`. Leave it out when the adapter does not see the text |

Missing numbers may be left out. Skip responses with no token counts, unless the agent never stores them.
Never read or emit prompt text, code or credentials. Sources are read-only: use `ctx.db(path, fn)` for SQLite.

Helpers: `ctx.home`, `ctx.env`, `ctx.roots(id, ...dirs)` (existing dirs plus the user's extra ones), `ctx.walk(dir, regex)`,
`ctx.jsonl(path, ...needles)` (skips lines that contain none of the needles), `ctx.lines`, `ctx.json`, `ctx.db`,
`ctx.epoch`, `ctx.appData(...)`, `ctx.dataHome(...)`, `ctx.vscode(extensionId)`.

Tests live in `test/adapters-*.test.js` with small synthetic fixtures built in a temp home.
