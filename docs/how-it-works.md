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
| isbell.fmap.dev    |<===============>| gateway -- herdr -- agents |
+--------------------+     direct      +----------------------------+
     terminal and files go direct; through the relay only if that fails
```

- **No user data on the server**: the relay only pairs browsers with gateways and passes messages
  along. Redis holds routing and each machine's last status, all expiring within 15 minutes, never
  on disk. Your key, settings and read marks stay on your machines and in your browser.
- **Direct first**: terminals and files go over a WebRTC direct link; when none can be opened, the
  same traffic goes through the relay.
- **TLS, not end to end**: what goes through the relay is visible to the relay as it passes. If that
  matters to you, [run your own](self-hosting.md).
- **One key per space**: each connection signs with the key, and the relay checks the signature
  without ever receiving it.
- **Gateways only dial out**: a machine opens no port.
- **Pages run apart**: an HTML page from a project runs on an origin of its own, so its scripts
  cannot reach the app or your key.
