# Murmello

A workspace for coding agents, running on your own computer.

Murmello runs the coding agents you already use, with your own installs and sign-ins, side by side in one desktop app.
An engine on your computer starts and drives each agent; the app shows their conversations, terminals, files and
changes, and lets you arrange them on boards. No account is needed.

> Murmello is in early development. Expect things to move and break until the first release.

## Layout

| Folder      | What it holds                                                               |
| ----------- | --------------------------------------------------------------------------- |
| `engine/`   | The engine: one per computer, it runs agents and serves the app (Rust).     |
| `drivers/`  | One driver per coding agent, speaking that agent's own protocol.            |
| `contract/` | The API the apps use to reach the engine, and the suite that holds it.      |
| `ui/`       | The interface.                                                              |
| `desktop/`  | The desktop app that hosts the interface and starts the engine (Electron).  |
| `docs/`     | How the parts fit: start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). |

Folders appear as their code arrives.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

Apache License 2.0, see [LICENSE](LICENSE). The Murmello name and logo are not covered by it; see
[TRADEMARKS.md](TRADEMARKS.md).
