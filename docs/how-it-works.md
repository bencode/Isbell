# How it works

```text
+----------------------- relay server -------------------------+
|  relay <--> Redis: in memory only, every key expires         |
|  stores no user data, logs no message content                |
+-----^---------------------------------------------^----------+
      |                                             |
      | WSS: status,                                | WSS, dialled out
      | small calls                                 | by the gateway
      |                                             |
+-----+--------------+                 +------------+---------------+
| Browser            |     WebRTC      | Each of your Macs          |
| isbell.fmap.cn     |<===============>| gateway -- herdr -- agents |
+--------------------+     direct      +----------------------------+
     terminal and files go direct; through the relay until a direct link opens
```

- **No user data on the server**: the relay only pairs browsers with gateways and passes messages
  along. Redis holds routing and each machine's last status, all expiring within 15 minutes, never
  on disk. Your key, settings and read marks stay on your machines and in your browser.
- **Direct once it can be**: terminals and files open through the relay at once while a WebRTC direct
  link is set up. Once it opens, files read after that go over it, and an open terminal moves to it
  when you pause typing. When none can be opened, they stay on the relay. The `isbell` command waits
  for the link first, up to 10 seconds.
- **TLS, not end to end**: what goes through the relay is visible to the relay as it passes. If that
  matters to you, [run your own](self-hosting.md).
- **One key per space**: each connection signs with the key, and the relay checks the signature
  without ever receiving it.
- **Gateways only dial out**: a machine opens no port.
- **Pages run apart**: an HTML page from a project runs on an origin of its own, so its scripts
  cannot reach the app or your key.

## Names

- **An agent's name is its role**, who it is, taken by the agent: `isbell role name X`. Ask for one
  from the phone's new agent or `isbell agent start --name X`, which send it
  `Name yourself X, as isbell-tools says.`
- **Written in two places**:
  - Its herdr pane (`isbell_role`, plus the session that took it). The agent list, phone, pushes
    and `isbell agent <machine>/<name>` read this.
  - `~/.isbell/roles.json`, the role's memory (its sessions), lead and team. Only resuming, history
    and teams read this.
- **Only the session that took it**: a new agent in the pane starts unnamed. After `/clear`,
  Isbell's agent hook has the new session take the role the one before it had on the pane.
- **The pane's copy follows roles.json, the record.** herdr keeps no pane's metadata past its
  restart, and two writers can race. The gateway gives each pane the role roles.json gives its
  current session, or none, the latest session's pane when several of one role run. So a resumed
  session gets its role back. It reads roles.json at start and again when the file changes.
- **The pane's copy is written in three places only**: `isbell role name` (also `--clear`), the
  hook after `/clear`, and the gateway. Only `isbell role name` writes the session as well.
- **A tab shows what the agent does, not its role**: the title given with ✎ over it (herdr's pane
  label), else the task its terminal names, else its herdr name, else its kind and pane. The agent
  list marks the row of the tab shown.
- **Herdr names and pane ids are handles**, for `isbell agent`.
