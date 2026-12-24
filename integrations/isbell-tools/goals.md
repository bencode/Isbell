# Goals

Commands leave out `isbell`.

## Facts

- Goals of one parent come by importance, tasks of one goal in the order to do them: `--rank`.
- `''` clears an optional field; `goal update --parent 0` makes a goal a top one.
- `task archive <id>…` and `goal archive <id>` move what has ended to a file of its own;
  `archive restore <name>` brings it back.
  `task show` still finds an archived task.

## When

```text
goal open --[the user, or the lead they asked, judges its outcome holds]--> done
goal open --[given up]--> dropped
ended     --[the user or your lead asks]--> archived
```

- **Splitting a goal**, as a lead: `task add --goal <id> --owner <name> --outcome … '<title>'`;
  `--state backlog` for one not decided on.
- **Priority and due day**: only as the user gives them.
- **A reminder in Claude Code** of what waits for you when you stop, in `.claude/settings.json`:

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "sh -c 'jq -e .stop_hook_active >/dev/null && exit 0; me=$(isbell role mine | jq -r \".[0].name // empty\"); [ -n \"$me\" ] || exit 0; n=$(isbell task list --owner \"$me\" --state todo --state review | jq length); [ \"$n\" = 0 ] && exit 0; echo \"$n task(s) wait for you, to do or in review: isbell task list --owner $me\" >&2; exit 2'" } ] } ] } }
```
