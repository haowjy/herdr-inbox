# OpenUI Lang Reference — Live Query Tools

Interval is in seconds (clamped `>= 5s`; paused when hidden; off when ended).

| Tool | Args | Returns |
|---|---|---|
| `git_status` | `{}` | `{ branch, ahead, behind, clean, count, files: [{ path, status }] }` |
| `git_diff_stat` | `{}` | `{ files: [{ file, added, removed }], count, totalAdded, totalRemoved }` |
| `agents` | `{}` | `{ rows: [{ address, name, space, status, age }], count }` |

```
diff = Query("git_diff_stat", {}, { files: [] }, 5)
tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])
```
