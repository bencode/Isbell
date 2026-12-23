"""agent-hook.ps1 against agent-hook.sh: the same events leave the same store, tell herdr the same,
and the same install leaves the same config; on Windows, Windows PowerShell's run of it keeps a
session and installs as agent-hook.sh would. Needs sh and pwsh, or on Windows powershell:

    python -m unittest integrations/test_agent_hook.py
"""

import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SH = ["sh", os.path.join(HERE, "agent-hook.sh")]
PS = ["pwsh", "-NoProfile", "-NonInteractive", "-File", os.path.join(HERE, "agent-hook.ps1")]
WINDOWS_PS = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(HERE, "agent-hook.ps1")]
# What the store keeps of when: the two run at different times.
TIMES = ("started", "updated")
# What each registers the agents to run, as JSON writes it, its home written `~`.
RUNS_SH = "sh '~/.isbell/hooks/agent-hook.sh' report"
RUNS_PS = 'powershell -NoProfile -ExecutionPolicy Bypass -File \\"~/.isbell/hooks/agent-hook.ps1\\" report'
# A user's settings, which install and uninstall must keep as they were.
SETTINGS = {
    "env": {"KEY": "\u4f60\u597d", "Keys": "x", "Count": 0},
    "n": [1, 1.5, True, None, {}, []],
    "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "mine"}]}]},
}


class Herdr:
    """A herdr that takes reports on a socket, as herdr does, and keeps them; asked for its pane, it
    answers with `title` for the terminal's, or with an error when that is None; asked for the agent
    in it, with `agent`."""

    def __init__(self, path):
        self.reports = []
        self.title = ""
        self.agent = {}
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(path)
        self.server.listen()
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        while True:
            try:
                client, _ = self.server.accept()
            except OSError:
                return
            with client:
                request = json.loads(client.makefile().readline())
                answer = {"id": request["id"], "result": {}}
                if request["method"] == "pane.get":
                    if self.title is None:
                        answer = {"id": request["id"], "error": {"code": "pane_not_found", "message": "no pane"}}
                    else:
                        answer["result"] = {"pane": {"pane_id": request["params"]["pane_id"], "terminal_title_stripped": self.title}}
                elif request["method"] == "agent.get":
                    answer["result"] = {"agent": self.agent}
                else:
                    self.reports.append(request)
                client.sendall((json.dumps(answer) + "\n").encode())


def untimed(value):
    if isinstance(value, dict):
        return {k: untimed(v) for k, v in value.items() if k not in TIMES}
    if isinstance(value, list):
        return [untimed(v) for v in value]
    return value


def store_of(home):
    """Each file of the store, by its path in it, read as JSON (a month's file: line by line)."""
    store = os.path.join(home, ".isbell", "sessions")
    out = {}
    for dirpath, _, files in os.walk(store):
        for name in files:
            path = os.path.join(dirpath, name)
            with open(path, encoding="utf-8") as f:
                text = f.read()
            if name == ".lock":
                value = text
            elif name.endswith(".jsonl"):
                value = [untimed(json.loads(line)) for line in text.splitlines()]
            else:
                value = untimed(json.loads(text))
            out[os.path.relpath(path, store).replace(os.sep, "/")] = value
    return out


class Case(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)

    def home(self, hook):
        """A home of the hook's own."""
        path = os.path.join(self.tmp, "home-" + hook[0])
        os.makedirs(path, exist_ok=True)
        return path

    def run_hook(self, hook, args, event=None, env=None, under=()):
        """Runs the hook, under the command `under` when given."""
        home = self.home(hook)
        raw = event if isinstance(event, str) else json.dumps(event)
        return subprocess.run([*under, *hook, *args], input=raw.encode(), capture_output=True, timeout=60,
                              env={**os.environ, "HOME": home, "USERPROFILE": home, **(env or {})})

    def report(self, hook, agent, event, env=None):
        """What the hook says to the agent of the event."""
        ran = self.run_hook(hook, ["report", agent], event, env)
        self.assertEqual(ran.returncode, 0, ran.stderr.decode(errors="replace"))
        return ran.stdout.decode().strip()

    def installs(self, hook, settings=SETTINGS):
        """What install, status and uninstall leave in a Claude Code settings.json beside the user's
        own, with their exit codes and what they said wrong; and what install writes for agy and pi."""
        home = self.home(hook)
        flag = "--config-dir" if hook is SH else "-ConfigDir"
        config = os.path.join(home, "claude")
        os.makedirs(config)
        path = os.path.join(config, "settings.json")
        with open(path, "w", encoding="utf-8") as f:
            # Written with `\/`, as JavaScriptSerializer takes `"\/Date(0)\/"` for a date.
            f.write(json.dumps(settings).replace("/Date(0)/", "\\/Date(0)\\/"))
        home_written = home.replace("\\", "/")
        out = {}
        for step in ("install", "status", "uninstall", "status again"):
            ran = self.run_hook(hook, [step.split()[0], "claude", flag, config])
            with open(path, encoding="utf-8") as f:
                out[step] = (ran.returncode, f.read().replace(home_written, "~"))
            out["stderr"] = out.get("stderr", "") + ran.stderr.decode(errors="replace")
        for agent, name in (("agy", "hooks.json"), ("pi", "extensions/isbell-agent-hook.ts")):
            ran = self.run_hook(hook, ["install", agent, flag, os.path.join(home, agent)])
            self.assertEqual(ran.returncode, 0, ran.stderr.decode(errors="replace"))
            with open(os.path.join(home, agent, name), encoding="utf-8") as f:
                out[agent] = f.read().replace(home_written, "~")
        return out


@unittest.skipIf(os.name == "nt", "agent-hook.sh runs on Unix")
class Parity(Case):
    def setUp(self):
        super().setUp()
        # A project, with a worktree of it elsewhere, both outside the homes.
        self.project = os.path.join(self.tmp, "work", "app")
        os.makedirs(os.path.join(self.project, ".git", "worktrees", "feat"))
        os.makedirs(os.path.join(self.project, "src", "deep"))
        self.worktree = os.path.join(self.tmp, "work", "app-feat")
        os.makedirs(self.worktree)
        with open(os.path.join(self.worktree, ".git"), "w") as f:
            f.write("gitdir: ../app/.git/worktrees/feat\n")
        self.plain = os.path.join(self.tmp, "work", "notes")
        os.makedirs(self.plain)

    def test_the_store(self):
        transcript = os.path.join(self.tmp, "t.jsonl")
        events = [
            ("claude", {"hook_event_name": "SessionStart", "session_id": "a", "cwd": self.project}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": os.path.join(self.project, "src", "deep"),
                        "prompt": "  fix\tthe\n\n bug \u4f60\u597d \U0001f600 \u00a0end ", "transcript_path": transcript}),
            ("claude", {"hook_event_name": "Stop", "session_id": "a", "cwd": self.project}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": self.project, "prompt": "word " * 80}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": self.project,
                        "prompt": "<task-notification>done</task-notification>"}),
            # Not recorded: a subagent's, a session not yet asked anything, one with no absolute cwd,
            # an event spelt in another case.
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "b", "agent_id": "x", "cwd": self.project, "prompt": "sub"}),
            ("claude", {"hook_event_name": "Stop", "session_id": "c", "cwd": self.project}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "d", "cwd": "relative", "prompt": "hi"}),
            ("claude", {"hook_event_name": "userpromptsubmit", "session_id": "i", "cwd": self.project, "prompt": "hi"}),
            ("codex", {"hook_event_name": "UserPromptSubmit", "session_id": "e", "cwd": os.path.join(self.worktree, "x"),
                       "prompt": "in a worktree"}),
            ("codex", {"hook_event_name": "UserPromptSubmit", "session_id": "f", "cwd": self.plain,
                       "prompt": "plain \"quoted\" \\ \u0001 \\/Date(0)\\/"}),
            ("pi", {"hook_event_name": "UserPromptSubmit", "session_id": "g", "cwd": self.project, "prompt": "from pi"}),
            # agy names where it works in workspacePaths; a subagent's rootConversationId names its parent.
            ("agy", {"hookEventName": "PreInvocation", "conversationId": "h", "workspacePaths": [self.project],
                     "lastUserInput": "<USER_REQUEST>\nfrom agy\n</USER_REQUEST>", "transcriptPath": transcript}),
            ("agy", {"hookEventName": "Stop", "conversationId": "h", "rootConversationId": "h",
                     "workspacePaths": [self.project]}),
            ("agy", {"hookEventName": "PreInvocation", "conversationId": "h-sub", "rootConversationId": "h",
                     "cwd": self.project, "lastUserInput": "<USER_REQUEST>\nfrom agy sub\n</USER_REQUEST>"}),
            ("agy", "not json"),
            ("claude", "[1, 2]"),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": self.project, "prompt": "again"}),
        ]
        env = {"ISBELL_LAUNCH": "claude --model x"}
        said = {hook[0]: [self.report(hook, agent, event, env) for agent, event in events] for hook in (SH, PS)}
        sh, ps = store_of(self.home(SH)), store_of(self.home(PS))
        self.assertEqual(ps, sh)
        self.assertEqual(said["pwsh"], said["sh"])
        # The two projects, the worktree's being the project's.
        self.assertEqual(len([k for k in sh if k.endswith("/recent.json")]), 2)
        self.assertIn("from agy", json.dumps(sh, ensure_ascii=False))
        self.assertNotIn("h-sub", json.dumps(sh, ensure_ascii=False))

    def test_title(self):
        """At a turn's end the session keeps its terminal's title, as herdr has it, cut and collapsed."""
        socket_path = os.path.join(self.tmp, "herdr.sock")
        herdr = Herdr(socket_path)
        self.addCleanup(herdr.server.close)
        env = {"HERDR_ENV": "1", "HERDR_PANE_ID": "w1:p2", "HERDR_SOCKET_PATH": socket_path}
        long = "  Fix\n the   bug \u4f60\u597d \U0001f600 " + "word " * 60
        events = [
            ("", "claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": self.project, "prompt": "hi"}),
            (long, "claude", {"hook_event_name": "Stop", "session_id": "a", "cwd": self.project}),
            # Only a turn's end takes it; an empty title, or herdr's error, keeps the one before.
            ("other", "claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "cwd": self.project, "prompt": "more"}),
            (" \t ", "claude", {"hook_event_name": "Stop", "session_id": "a", "cwd": self.project}),
            (None, "claude", {"hook_event_name": "Stop", "session_id": "a", "cwd": self.project}),
            ("", "codex", {"hook_event_name": "UserPromptSubmit", "session_id": "c", "cwd": self.plain, "prompt": "x"}),
            ("Codex here", "codex", {"hook_event_name": "Stop", "session_id": "c", "cwd": self.plain}),
        ]
        for hook in (SH, PS):
            for title, agent, event in events:
                herdr.title = title
                self.report(hook, agent, event, env)
        sh, ps = store_of(self.home(SH)), store_of(self.home(PS))
        self.assertEqual(ps, sh)
        titles = sorted(v["title"] for k, v in sh.items() if "/sessions/" in k)
        self.assertEqual(titles[0], "Codex here")
        self.assertTrue(titles[1].startswith("Fix the bug \u4f60\u597d \U0001f600 word"))
        self.assertEqual(len(titles[1]), 200)

    def test_herdr(self):
        socket_path = os.path.join(self.tmp, "herdr.sock")
        herdr = Herdr(socket_path)
        self.addCleanup(herdr.server.close)
        env = {"HERDR_ENV": "1", "HERDR_PANE_ID": "w1:p2", "HERDR_SOCKET_PATH": socket_path}
        events = [
            ("claude", {"hook_event_name": "SessionStart", "session_id": "a", "permission_mode": "plan"}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "prompt": " what\nnow "}),
            ("claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a", "prompt": "<task-notification>x"}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "Bash",
                        "tool_input": {"command": "ls -la", "description": "List  files"}}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "Bash", "tool_input": {"command": "ls"}}),
            ("claude", {"hook_event_name": "PermissionRequest", "session_id": "a", "tool_name": "Edit",
                        "tool_input": {"file_path": "/x/y/z.ts"}}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "ExitPlanMode",
                        "tool_input": {"plan": "\n  \n## The plan\nsteps"}}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "Grep", "tool_input": {"pattern": "a.*b"}}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "mcp__x__y", "tool_input": {}}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "tool_name": "Read", "tool_input": "odd"}),
            ("claude", {"hook_event_name": "PostToolUse", "session_id": "a"}),
            ("claude", {"hook_event_name": "Stop", "session_id": "a"}),
            # Not told: an event of no tokens, a subagent's.
            ("claude", {"hook_event_name": "Notification", "session_id": "a"}),
            ("claude", {"hook_event_name": "PreToolUse", "session_id": "a", "agent_id": "sub", "tool_name": "Bash"}),
            ("codex", {"hook_event_name": "PreToolUse", "session_id": "c", "tool_name": "apply_patch",
                       "tool_input": {"command": "*** Begin Patch\n*** Update File: /x/a.rs\n*** Add File: b.md\n"}}),
            ("pi", {"hook_event_name": "PreToolUse", "session_id": "p", "tool_name": "Write", "tool_input": {"file_path": "/a/b.md"}}),
            # What pi is set to, told with its events and as it is chosen: no share right after a
            # compaction, no context where the window is unknown.
            ("pi", {"hook_event_name": "Stop", "session_id": "p",
                    "isbell_pi": {"model": "m", "thinking": "high", "context_used": 12.34, "context_window": 200000}}),
            ("pi", {"hook_event_name": "PiState", "session_id": "p",
                    "isbell_pi": {"model": "m", "context_used": None, "context_window": 1000000}}),
            ("pi", {"hook_event_name": "PiState", "session_id": "p", "isbell_pi": {"model": "m"}}),
            ("agy", {"hookEventName": "PreInvocation", "conversationId": "g", "lastUserInput": "<USER_REQUEST>\nhey\n</USER_REQUEST>"}),
            ("agy", {"hookEventName": "Stop", "conversationId": "g", "rootConversationId": "g"}),
            # agy subagents carry their parent's rootConversationId and must not overwrite the pane's session.
            ("agy", {"hookEventName": "SessionStart", "conversationId": "g-sub", "rootConversationId": "g", "lastUserInput": ""}),
            ("agy", {"hookEventName": "PreInvocation", "conversationId": "g-sub", "rootConversationId": "g", "lastUserInput": ""}),
            ("agy", {"hookEventName": "Stop", "conversationId": "g-sub", "rootConversationId": "g", "lastUserInput": ""}),
        ]
        reports = {}
        for hook in (SH, PS):
            for agent, event in events:
                self.report(hook, agent, event, env)
            reports[hook[0]] = list(herdr.reports)
            herdr.reports.clear()
        for report in reports["sh"] + reports["pwsh"]:
            self.assertTrue(report.pop("id").startswith("isbell:"))
            self.assertIsInstance(report["params"].pop("seq"), int)
        self.assertEqual(len(reports["sh"]), 19)
        self.assertNotIn("g-sub", json.dumps(reports["sh"]))
        told = [r["params"]["tokens"] for r in reports["sh"] if "isbell_model" in r["params"]["tokens"]]
        self.assertEqual([t.get("isbell_context") for t in told], ["12.3/200000", "?/1000000", None])
        self.assertEqual([t.get("isbell_effort") for t in told], ["high", None, None])
        self.assertEqual(reports["pwsh"], reports["sh"])

    def test_a_role_goes_on_after_a_clear(self):
        socket_path = os.path.join(self.tmp, "herdr.sock")
        herdr = Herdr(socket_path)
        self.addCleanup(herdr.server.close)
        # An isbell that notes the session it runs for and the role that session takes.
        took = os.path.join(self.tmp, "took")
        isbell = os.path.join(self.tmp, "bin", "isbell")
        os.makedirs(os.path.dirname(isbell))
        with open(isbell, "w") as f:
            f.write('#!/bin/sh\necho "$CLAUDE_CODE_SESSION_ID$ANTIGRAVITY_CONVERSATION_ID $4" >> "%s"\n' % took)
        os.chmod(isbell, 0o755)
        env = {"HERDR_ENV": "1", "HERDR_PANE_ID": "w1:p2", "HERDR_SOCKET_PATH": socket_path,
               "PATH": os.path.dirname(isbell) + os.pathsep + os.environ["PATH"],
               "CLAUDE_CODE_SESSION_ID": "", "ANTIGRAVITY_CONVERSATION_ID": ""}
        starts = {
            "claude": lambda sid, source: {"hook_event_name": "SessionStart", "session_id": sid, "source": source},
            # agy says nothing of a clear.
            "agy": lambda sid, _: {"hookEventName": "SessionStart", "conversationId": sid, "rootConversationId": sid},
        }
        for hook in (SH, PS):
            for agent, start in starts.items():
                pane = {"tokens": {"isbell_agent": agent, "isbell_session": "old", "isbell_role": "Hertz",
                                   "isbell_role_session": "old"}}
                # Started again in the pane, the agent is another: herdr has no session of it yet.
                herdr.agent = {**pane, "agent_session": None}
                self.report(hook, agent, start("again", "startup"), env)
                herdr.agent = {**pane, "agent_session": {"agent": agent, "kind": "id", "value": "old"}}
                self.report(hook, agent, start("cleared", "clear"), env)
                # Taken aside, for the agent not to wait.
                deadline = time.monotonic() + 10
                while not os.path.exists(took) and time.monotonic() < deadline:
                    time.sleep(0.05)
                time.sleep(0.3)
                self.assertTrue(os.path.exists(took), "%s, %s: no role taken" % (hook[0], agent))
                with open(took) as f:
                    self.assertEqual(f.read(), "cleared Hertz\n", "%s, %s" % (hook[0], agent))
                os.remove(took)

    def test_install(self):
        sh, ps = self.installs(SH), self.installs(PS)
        for step in ("install", "status", "uninstall", "status again"):
            self.assertEqual((ps[step][0], ps[step][1].replace(RUNS_PS, RUNS_SH)), sh[step], step + ": " + ps["stderr"])
        self.assertEqual(json.loads(ps["uninstall"][1]), SETTINGS)
        self.assertEqual(ps["agy"].replace(RUNS_PS, RUNS_SH), sh["agy"])
        # pi's extension differs only in what it runs.
        differ = [(a, b) for a, b in zip(sh["pi"].splitlines(), ps["pi"].replace("agent-hook.ps1", "agent-hook.sh").splitlines()) if a != b]
        self.assertEqual(len(differ), 1)
        self.assertIn('spawn("powershell"', differ[0][1])


@unittest.skipIf(os.name == "nt", "agent-hook.sh runs on Unix")
class Nested(Case):
    """An agent another agent runs as a command has that agent's pane in its env, but speaks for
    neither the pane nor the user's sessions. (Windows' own processes: WindowsPowerShell.)"""

    def speaks(self, processes):
        """Whether the hook, run by the last of `processes` (each run by the one before it), tells
        herdr of its session, and whether it records it."""
        names = [line.split() for line in processes]
        agent = names[-1][0]
        bin = tempfile.mkdtemp(dir=self.tmp)
        command = SH + ["report", agent]
        # Each is bash by another name, running a script by the name of its first argument. herdr's
        # server is above them all, so what runs the tests is not looked at.
        for name, script in reversed([("herdr", "server"), *((n[0], n[1] if len(n) > 1 else "run") for n in names)]):
            with open(os.path.join(bin, script), "w") as f:
                f.write('"$@"; exit $?\n')
            command = ["bash", "-c", 'exec -a "$0" bash "$@"', name, script, *command]
        herdr = Herdr(os.path.join(bin, "s"))
        self.addCleanup(herdr.server.close)
        event = {"hook_event_name": "UserPromptSubmit", "session_id": "s", "cwd": bin, "prompt": "hi",
                 "hookEventName": "PreInvocation", "conversationId": "s", "lastUserInput": "hi"}
        ran = subprocess.run(command, input=json.dumps(event).encode(), capture_output=True, timeout=60, cwd=bin,
                             env={**os.environ, "HOME": bin, "HERDR_ENV": "1", "HERDR_PANE_ID": "w1:p2",
                                  "HERDR_SOCKET_PATH": os.path.join(bin, "s")})
        self.assertEqual((ran.returncode, ran.stderr), (0, b""))
        self.assertEqual(ran.stdout.decode().strip(), "{}" if agent == "agy" else "")
        return bool(herdr.reports), bool(store_of(bin))

    def test_who_speaks(self):
        agents = ("claude", "codex", "pi", "agy")
        cases = {
            **{("zsh", a): (True, True) for a in agents},
            # What starts an agent is not another: a wrapper of the user's, its own launcher.
            ("zsh", "reclaude", "claude"): (True, True),
            ("zsh", "codex", "codex"): (True, True),
            # The agent that herdr's server was started from is not one of its panes'.
            ("claude", "zsh", "herdr server", "zsh", "claude"): (True, True),
            **{("zsh", a, "zsh", b): (False, False) for a in agents for b in agents},
            ("zsh", "claude", "codex"): (False, False),
            # Codex's shared daemon serves the user's sessions, in panes other than its env's.
            ("codex app-server",): (False, True),
            # It stays under the codex that first started it, another agent's too.
            ("zsh", "claude", "zsh", "codex", "codex app-server"): (False, True),
        }
        for processes, spoke in cases.items():
            with self.subTest(" > ".join(processes)):
                self.assertEqual(self.speaks(processes), spoke)


@unittest.skipIf(os.name == "nt", "agent-hook.sh runs on Unix")
class PiExtension(Case):
    """What pi's extension tells the hook, run by node with pi's own events."""

    def test_new_is_told_as_a_clear(self):
        # For the hook to carry the pane's role over; no other start of a session does.
        home = self.home(SH)
        ran = self.run_hook(SH, ["install", "pi", "--config-dir", os.path.join(home, "pi")])
        self.assertEqual(ran.returncode, 0, ran.stderr.decode(errors="replace"))
        extension = os.path.join(home, "extension.mjs")
        shutil.copy(os.path.join(home, "pi", "extensions", "isbell-agent-hook.ts"), extension)
        told = os.path.join(home, "told")
        with open(os.path.join(home, ".isbell", "hooks", "agent-hook.sh"), "w") as f:
            f.write('cat >> "$HOME/told"; echo >> "$HOME/told"\n')
        subprocess.run(["node", "--input-type=module", "-e", """
            const { default: extend } = await import(process.argv[1]);
            const on = {};
            extend({ on: (name, f) => (on[name] = f) });
            const ctx = { cwd: "/", sessionManager: { getSessionFile: () => "/s", getSessionId: () => "s" } };
            for (const reason of ["startup", "new", "resume", "fork", "reload"])
              on.session_start({ type: "session_start", reason }, ctx);
        """, extension], check=True, timeout=60, env={**os.environ, "HOME": home})
        with open(told) as f:
            events = [json.loads(line) for line in f]
        self.assertEqual([e["hook_event_name"] for e in events], ["SessionStart"] * 5)
        self.assertEqual([e.get("source") for e in events], [None, "clear", None, None, None])


@unittest.skipUnless(os.name == "nt", "Windows PowerShell runs on Windows")
class WindowsPowerShell(Case):
    """What runs the hook on Windows: Windows PowerShell 5.1, which reads JSON with .NET's reader."""

    def test_a_session(self):
        project = os.path.join(self.tmp, "work", "app")
        os.makedirs(os.path.join(project, ".git"))
        os.makedirs(os.path.join(project, "src"))
        prompt = " fix\n it \u4f60\u597d \U0001f600 \\/Date(0)\\/"
        asked = "fix it \u4f60\u597d \U0001f600 \\/Date(0)\\/"
        self.report(WINDOWS_PS, "claude", {"hook_event_name": "UserPromptSubmit", "session_id": "a",
                                           "cwd": os.path.join(project, "src"), "prompt": prompt})
        self.report(WINDOWS_PS, "claude", {"hook_event_name": "Stop", "session_id": "a", "cwd": project})
        # agy names where it works in workspacePaths; a subagent's rootConversationId names its parent.
        self.report(WINDOWS_PS, "agy", {"hookEventName": "PreInvocation", "conversationId": "h",
                                        "rootConversationId": "h", "workspacePaths": [project],
                                        "lastUserInput": "<USER_REQUEST>\nfrom agy\n</USER_REQUEST>"})
        self.assertEqual(self.report(WINDOWS_PS, "agy", {"hookEventName": "PreInvocation", "conversationId": "h-sub",
                                                         "rootConversationId": "h", "cwd": project,
                                                         "lastUserInput": "<USER_REQUEST>\nfrom agy sub\n</USER_REQUEST>"}), "{}")
        self.assertEqual(self.report(WINDOWS_PS, "agy", "not json"), "{}")
        # An agent another runs as a command is not recorded; one its own launcher runs is. Each is
        # cmd.exe by the agent's name.
        cmd = os.environ["COMSPEC"]
        claude, codex = (os.path.join(self.tmp, name + ".exe") for name in ("claude", "codex"))
        shutil.copy(cmd, claude)
        shutil.copy(cmd, codex)
        run = ["/d", "/c"]
        # Codex's shared daemon serves the user's sessions, whichever agent's codex started it.
        for agent, session, above in (("claude", "n1", [claude, *run, cmd, *run, claude, *run]),
                                      ("claude", "n2", [codex, *run, claude, *run]),
                                      ("claude", "b", [claude, *run, claude, *run]),
                                      ("codex", "d", [claude, *run, codex, *run, codex, "app-server", *run])):
            ran = self.run_hook(WINDOWS_PS, ["report", agent], {"hook_event_name": "UserPromptSubmit", "session_id": session,
                                                                   "cwd": project, "prompt": session}, under=above)
            self.assertEqual((ran.returncode, ran.stderr), (0, b""))

        root = project.replace("\\", "/")
        root = root[0].upper() + root[1:]
        key = "%s-%s" % (re.sub(r"[^A-Za-z0-9]+", "-", root)[-48:].strip("-"), hashlib.sha1(root.encode()).hexdigest()[:8])
        store = store_of(self.home(WINDOWS_PS))
        self.assertEqual(list(store["roots.json"]), [root])
        session = {"agent": "claude", "id": "a", "cwd": root + "/src", "first": asked, "last": asked}
        self.assertEqual(store[key + "/sessions/claude-a.json"], session)
        agy = {"agent": "agy", "id": "h", "cwd": root, "first": "from agy", "last": "from agy"}
        launched = {"agent": "claude", "id": "b", "cwd": root, "first": "b", "last": "b"}
        served = {"agent": "codex", "id": "d", "cwd": root, "first": "d", "last": "d"}
        self.assertEqual(store[key + "/recent.json"], [served, launched, agy, session])

    def test_install(self):
        # What pwsh, which runs it in the Linux tests, cannot read, but Windows PowerShell's reader can:
        # keys only their case tells apart, a string .NET would take for a date.
        settings = {**SETTINGS, "env": {**SETTINGS["env"], "key": "case", "date": "/Date(0)/"}}
        out = self.installs(WINDOWS_PS, settings)
        self.assertEqual([out[step][0] for step in ("install", "status", "uninstall", "status again")], [0, 0, 0, 1])
        self.assertEqual(json.loads(out["uninstall"][1]), settings)
        installed = json.loads(out["install"][1])
        self.assertEqual({k: v for k, v in installed.items() if k != "hooks"}, {k: v for k, v in settings.items() if k != "hooks"})
        self.assertEqual(len(installed["hooks"]), 6)
        stop = installed["hooks"]["Stop"]
        self.assertEqual(stop[0], SETTINGS["hooks"]["Stop"][0])
        self.assertEqual(stop[1]["hooks"][0]["command"], RUNS_PS.replace('\\"', '"') + " claude")
        self.assertEqual(list(json.loads(out["agy"])["isbell"]), ["SessionStart", "PreInvocation", "Stop"])


if __name__ == "__main__":
    unittest.main()
