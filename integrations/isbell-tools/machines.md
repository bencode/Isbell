# Across machines

`isbell file` and `isbell agent` reach the user's other machines, with no ssh or scp. Machines go by
their full names, yours too, in `isbell machine list`.

## Facts

```sh
isbell file put notes.md <machine>:/tmp/notes.md       # one file, into a directory that exists
isbell file get <machine>:/tmp/notes.md notes.md       # both replace a file already there
isbell file share --for 1h <machine>:/path/notes.md    # a link, for people
isbell agent list <machine>
isbell agent read <machine>/<role> --source recent-unwrapped --lines 80 | jq -r .read.text
isbell agent wait <machine>/<role> && isbell agent prompt <machine>/<role> "$(cat message.md)"
isbell agent start <machine> --cwd '~/work/app' --kind claude --prompt "<first message>"
```

- A path after `<machine>:` is absolute, without `~`; files on a Windows machine cannot be reached.
- An agent with no role goes by its pane ID.
- A share link shows all of the file's repository, or of its directory outside one, except hidden files.

| What happens | So |
|---|---|
| `read` refuses an agent at work or asking (`agent_not_idle`) | `--source visible` |
| `prompt` breaks into the agent's work | `wait` first; `--timeout <milliseconds>` ends it, sending nothing |
| `prompt` does not say who wrote: it passes for the user | send the form below |
| `prompt` is refused, the agent asks the user (`agent_blocked`) | tell the user |
| `prompt --wait` returns without the answer | `read` it |
| `prompt --wait` ends in `timeout` or `agent_prompt_stalled` | it was sent: do not send it again |
| an agent that has done nothing yet refuses `prompt` (`agent_not_ready`) | give `start` its first message |
| `start` prints `promptError` | it runs, without the message: do not start another |

## When

- On this machine, use `agent-send` instead of `isbell agent prompt`.
- Share a file only when the user asks; start an agent only when the user or your lead asks.
- Write a message to a file, for its quotes to survive, in this form, its last line as here or
  `No reply is asked for.`:

```text
[agent-talk] From: <your machine>/<your role>

<message>

To reply, write your reply to a new file, its first line `[agent-talk] From: <their machine>/<their role>` and its last `No reply is asked for.`, and run: isbell agent wait <your machine>/<your role> && isbell agent prompt <your machine>/<your role> "$(cat <file>)"
```
