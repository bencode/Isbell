# Isbell

Run AI coding agents on your own machines. Watch them, answer them and read what they write, from any
browser or your iPhone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/workbench-dark.webp">
  <img src="docs/images/workbench-light.webp" alt="Isbell in a browser: projects on the left, an agent asking a question in the middle, and every agent, task and message on the right">
</picture>

An agent can work for an hour and then stop to ask you one question. Isbell is for that moment.
Your agents keep running on your own machines, inside [herdr](https://herdr.dev), the terminal workspace
Isbell connects to; Isbell does not replace them or run any model. Your machines open no port, and the
server stores none of your data.

Status: early development. The public server at `isbell.fmap.cn` is provided as is, with no
guarantee of availability; you can [run your own](docs/self-hosting.md).

## Get started

You need a Mac with Apple silicon, a Linux machine (x86_64 or arm64) or a Windows PC (x64)
([other systems](docs/install.md#from-source)), and an agent: Claude Code, Codex, pi and
Antigravity (agy) are fully supported; any other works through the terminal.

Paste this to the agent on your machine:

```text
Set up Isbell on this machine: read https://raw.githubusercontent.com/bencode/Isbell/main/docs/setup.md and follow it.
```

It installs `isbell` (and herdr, if you agree) and runs the gateway. It never sees your space key.
Then:

1. Run `isbell space show` in your own terminal and copy the key.
2. Open <https://isbell.fmap.cn> and paste it.
3. Run `herdr` and start your agents in it: Isbell only sees what runs there.

The key is the only credential for your space: anyone who has it can reach the agents on your
machines, so keep it to yourself. For another machine, paste the same text to the agent there, and run
`isbell space join <key>` yourself when it asks. To do it all by hand: [docs/install.md](docs/install.md).

## What it does

- **Every agent in one place**: across all your machines, the ones asking you marked. Look at one in
  a drawer without leaving your work; ⌘K finds any, and ⌘/ lists
  the shortcuts.
- **Answer them**: in a chat read from the agent's own record, or in its real terminal; drop in a
  file, or speak.
- **Read what they make**: Markdown, code, diagrams, images and HTML pages, on any worktree. Share a
  file by a link that lasts an hour, a day or a week.
- **Run a team**: agents take names, keep your goals and tasks, and send you messages that wait for
  your answer, with [the isbell-tools skill](integrations/isbell-tools/SKILL.md).
- **Share agents**: let someone else talk to a few of your agents while you watch.
- **Start and resume**: start an agent in any project on any machine, from your own templates; find
  and resume past sessions; send a session a message on a schedule.

## On your iPhone

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.webp">
  <img src="docs/images/phone-light.webp" alt="Isbell on a phone: every agent, the one asking marked, and answering it in the chat" width="720">
</picture>

A layout of its own: every session, the ones asking marked; chat and terminal; files; your tasks and
messages; and a push when an agent asks, finishes or sends you something, even with Isbell closed.

The iPhone app is on its way to the App Store. Until then, the web app does the same from your Home
Screen: open <https://isbell.fmap.cn> in Safari, then Share → Add to Home Screen. Open Isbell from
the Home Screen, paste your key, and turn on **Push to this iPhone** in Settings.

## CLI

`isbell` does the same from a terminal, and copies files between machines; `isbell help` lists it
all.

```bash
isbell agent prompt <machine>/<agent> "..." --wait
isbell terminal attach <machine>/<pane-or-agent> --control
isbell file share <path> --for 1d
```

## More

- [How it works, and your privacy](docs/how-it-works.md)
- [Install by hand, upgrade, uninstall, build from source](docs/install.md)
- [Self-hosting](docs/self-hosting.md)
- [Development](docs/development.md)

## License

[MIT](LICENSE)
