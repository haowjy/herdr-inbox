# OpenUI Lang Reference — Live Query Tools

Interval is in seconds (clamped `>= 5s`; paused while herdr's window is hidden; off when ended). Every tool runs in your terminal's working directory, on your machine.

| Tool | Args | Returns |
|---|---|---|
| `git_status` | `{}` | `{ branch, ahead, behind, clean, count, files: [{ path, status }] }` |
| `git_diff_stat` | `{}` | `{ files: [{ file, added, removed }], count, totalAdded, totalRemoved }` |
| `agents` | `{}` | `{ rows: [{ address, name, space, status, age }], count }` |
| `command` | `{ run: ["program", "arg", ...], timeout?: seconds }` | its stdout: JSON when it parses, else `{ text, lines }`. A failing exit shows as a query error. |

```
diff = Query("git_diff_stat", {}, { files: [] }, 5)
tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])
log = Query("command", { run: ["git", "log", "--oneline", "-5"] }, { text: "" }, 30)
recent = TextContent(log.text)
```

Your command runs while the user has your page open (in a tab, window or split), again every interval, until you end or patch the Query away (without an interval it runs once). The page header names it. Keep it read-only and quick: no installs, writes, network loops or anything that needs input.
