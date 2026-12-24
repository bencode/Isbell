# Roles

A name is a role: it lasts, and the sessions that took it are its memory. Commands leave out `isbell`.

## Facts

- Named again: a role with only your session is renamed, and keeps its lead and tasks. Else your
  session moves to the role of the new name; the old one keeps its lead and tasks.
- After a resume, or `/clear`, your session has its role back by itself.
- `role list`: `live` is where a role runs now. `open` without `live` was cut short, as when the Mac
  went down.
- `role show <name> --limit 3`: its sessions, the latest first. Their files, by `id`, under `home`
  when given:

| `agent` | File |
|---|---|
| claude | `~/.claude/projects/*/<id>.jsonl` |
| codex | `~/.codex/sessions/*/*/*/rollout-*-<id>.jsonl` |
| pi | `~/.pi/agent/sessions/*/*_<id>.jsonl` |
| agy | `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl` |

- `<this directory>/role-resume <name>` resumes the latest session in a new pane, has it take its name
  back and join its lead, and prints the pane. Exit 3: it runs already, use `agent-send`. Exit 4: it
  runs, but was not told its name.
- `agent stop <machine>/<role>` ends an idle agent; its session and role stay. `machine list` has this
  machine's name.

## When

- **`[isbell role: X]` in what the user writes** names a role: `role show X`, then read its sessions or
  talk to it.
- **Reading a memory**: the end of the latest session, not whole files.
- **Carrying a role on**: only when asked. Read its memory, then `role name <it>`.
- **Bringing back, or stopping**: only when the user or your lead asks.

```text
a role named        --> role-resume <name>
the work described  --> role list, read the likely ones' memory, say which you found
                        --[the user agrees]--> role-resume
a team              --> role team <lead> --[the user agrees]--> role-resume each, the lead first
all cut short       --> role list --open --[the user agrees]--> role-resume each, in that order
```

- **Refused, or still running after a stop**: tell the user; do not force it.
