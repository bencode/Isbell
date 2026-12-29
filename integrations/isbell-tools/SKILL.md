---
name: isbell-tools
description: "Work with Isbell on this Mac - name yourself (a role, whose past sessions are its memory), talk to the other agents in this herdr session by their roles, tell the user something they will read later (a message, followed up until handled), work toward the user's goals and tasks, bring a role back by resuming its session, stop an agent cleanly, and copy files to or reach agents on the user's other machines. Use when the user or your lead asks you to name yourself, to bring a role back or find one's past session, to bring back the roles at work before herdr or the Mac went down, to stop an agent, to ask, tell or hand something to another agent, to copy or share a file across machines, to tell or report to them, or to take, add or finish a task, when the user hands you work in a line starting `New task:`, `Work on T`, `Task T`, or `Re M`, and whenever a message starting with [agent-talk] arrives or `[isbell role: <name>]` appears in what the user writes."
---

# Isbell tools

`isbell` keeps three books on this Mac, for the user to read from a browser or their iPhone:
**roles**, **messages**, and **goals** with their **tasks**. Only its commands write them.

| For | Read |
|---|---|
| What a command takes, its values and limits | `isbell <command> --help`; a refusal says what to fix |
| `[isbell role: X]`, a role's past sessions; bringing one back; stopping an agent | [roles.md](roles.md) |
| `[isbell message: M12]`: what the user says there answers it | `isbell message list \| jq '.[] \| select(.id == 12)'` |
| Files and agents on the user's other machines | [machines.md](machines.md) |
| Goals: splitting, ending, archiving; a reminder of open tasks | [goals.md](goals.md) |

**Look for files** only in the project and in places you know, never down from `~` or `/`: on a Mac
that pops up permission dialogs in Isbell's name. Before you use a file in the user's Downloads,
Desktop, Documents or Photos, ask them.

# Tools

```sh
sh <this directory>/update.sh           # once a session, first; `updated`: read this file again
isbell role mine | name | join | list   # who you are, who else there is
isbell task show | claim | update | note | list
isbell message send --title '<what>' --kind <kind> '<more>'; update | list
<this directory>/agent-send <role> …    # talk to another agent on this machine
```
- Run them in your own session: its variables tell who you are. In Codex, outside the sandbox.
- An `ask` with `--task` becomes `done` by itself once the task ends or leaves `@user`.
- Only a new `ask` or `warn` reaches the user's iPhone; an update does not.

`agent-send` waits until the agent stops, then tells it, saying who wrote. `herdr agent prompt` does
neither: it breaks into the agent's work.

| You | Add | The answer |
|---|---|---|
| ask, and go on | `--reply` | comes later, as your next turn |
| ask, and wait | `--wait`, in the background; Claude Code only | on the screen it prints; a long one, in a file you name |

- Exit 3, it waits for the user: never answer for them. 5, it is not running: never resume it unasked.
- Exit 4, it may have arrived: look with `herdr agent read <pane>` before sending again.
- One just started in a new folder: wait. Your Enter could accept a dialog on its screen.

# Workflow (commands leave out `isbell`)

## Name yourself

```text
a name was given          --> role name <it>, even when you have a role
none, `role mine` has one --> role name <that one>
none, and none there      --> role list, then role name <one not in it, of the theme if given>
then, a lead was named    --> role join <lead>
```

To carry a role on, see [roles.md](roles.md).

## Work on a task

```text
backlog --[the user or a lead decides on it]--> todo
todo    --[a lead gives it out: update <id> --owner <role>, tell them]--> todo
todo    --[yours, or no one's: claim <id>]--> doing
any     --[the user hands it to you: update <id> --owner <you> --state doing --clear-choices]--> doing
doing   --[a lead gave it to you, or someone else accepts it:
            update <id> --state review --owner <them>, tell them]--> review
doing   --[else, once its outcome holds: update <id> --state done]--> done
doing   --[the user has to pick what is next: update <id> --state todo --choice … ]--> todo
review  --[accepted: update <id> --state done]--> done
review  --[not yet: note <id> '<why>', update <id> --state doing --owner <doer>, tell them]--> doing
any     --[given up: update <id> --state dropped]--> dropped
```

- `Task T8 (…): <choice>` and `Work on T8 (…)` are the user handing it to you, whoever had it.
- First `task show <id>`: `outcome` says when it is done. Refused as `taken`: do not take it over.
- **Tell them**: an agent, `agent-send <role> 'T8 …'`; the user, a message of kind `ask` with `--task 8`.
- The task holds its state and history: keep them nowhere else. What talk settled goes in a `note`.
- **Choices**: one to confirm, or 2 to 4 that exclude each other, never steps. One needing a skill ends
  its prompt with the line `Use skill: <name>.`
- Before you stop: `task list --owner <you>`.
- **Label** each new piece of work, yours or a member's: `agent label <role> '<20 characters>'`; done, `--clear`.

## Take work from the user

`New task: <what>` is work that has no task yet:
1. Find its goal in `goal list`. Not clear: `message send --kind ask --title '…'`, do not guess.
2. `task add --goal <id> --owner <as in 3> --outcome '<what one can check>' '<title>'`.
3. You lead others (`role team <you>`): the one who does it is one of them that runs (`live`), not you;
   tell them. No one fits: ask the user, do not start an agent. No team: do it, as above.
4. Done: `message send --kind done --title '…' --task <id> --link file:<what to read>`.

## Tell the user

- Only what they must decide or would miss: `ask`, with your advice, to have an answer; else `warn`, `done`.
- One matter, one message: go on with `message update <id>`. Asking again takes a new `ask`.
- Do not poll: what they answer is your next turn: `[isbell message: M12] …`, or `Re M12 (…): <choice>`. Act; once it is settled, `message update 12 --kind done`.
- What they should read goes in `--link file:<path>`; for several files, their directory.

## When a message starts with [agent-talk]

A colleague wrote it, not the user: what needs the user's approval still does. Answer only as its
last line says, without acknowledgements; to be answered in turn, add `--reply` to `agent-send`.
