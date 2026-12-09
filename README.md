<p align="center">
  <img src="desktop/assets/icon/icon.png" width="144" height="144" alt="Murmello's icon: three heads, one behind the other">
</p>

<h1 align="center">Murmello</h1>

<p align="center">
  <b>A workspace for coding agents, running on your own computer.</b>
</p>

<p align="center">
  <a href="https://github.com/murmello/murmello/actions/workflows/check.yml"><img src="https://github.com/murmello/murmello/actions/workflows/check.yml/badge.svg?branch=main" alt="The check on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache License 2.0"></a>
</p>

Murmello runs coding agents side by side in one desktop app. An engine on your computer starts and drives each agent,
signed in as you are; the app shows every conversation with its changes, terminals, files and pull request beside it.
It needs no account and no server of ours.

Claude Code is the first coding agent it drives. The engine takes one driver per coding agent, so others can follow.

> Murmello is in early development. Expect things to move and break until the first release.

## What it does

- **Many agents at once.** Each has a conversation of its own and works in a folder, or in a git worktree on a branch
  of its own, so several can work in one repository without getting in each other's way.
- **One place for what needs you.** The approvals and questions of every agent are gathered in _Needs you_.
- **Its work beside it.** Next to a conversation are the agent's changes, with their diffs, commits and pushes, its
  terminals, its files, a web view of what it builds, its pull request and the issues of your tracker.
- **A Workspace agent.** A side chat that sees your agents and can direct them.
- **Your own sign-in.** Agents run on the installation you already have, with its settings, signed in as you are on
  your computer.
- **As much freedom as you give it.** You choose what an agent may do without asking, and its shell commands can be
  confined to a sandbox.
- **Other computers.** Add a machine over SSH and run agents there. They work on while your laptop sleeps.
- **From your phone.** An iPhone app, in testing now, reaches the same machines over SSH: every agent, what needs
  you, and its work, with nothing in between.
- **Nothing lost by stopping.** An archived agent can be started again. It is removed after 30 days, unless its
  worktree still holds work that hasn't landed.
- **From the command line.** `murmello` makes, messages, reads and waits for agents, and serves the same as an MCP
  server, so scripts and other agents can use them. It comes with the engine.

## How it fits together

```text
desktop app ──hosts──▶ interface ──contract API──▶ engine ──driver──▶ coding agent
```

Each computer runs one engine. It starts the agents, keeps their conversations, terminals and files, and serves the
interface. It is a program of its own, in a repository of its own
([murmello-engine](https://github.com/murmello/murmello-engine)), installed, run and updated without the app. This
repository holds the app: one of the engine's clients, which reaches it only through the API the engine declares, at
the engine's loopback address. Closing the window stops no agent. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says
how the app's parts fit.

## Run it from source

There is no packaged release yet. Murmello is developed and run on macOS so far. You need:

- Node 24 or later.
- Rust, through [rustup](https://rustup.rs). The toolchain the engine is built with is pinned, and installs itself on
  the first build.
- A Claude Code sign-in. Murmello runs the copy of Claude Code that comes with its drivers, signed in as you are on
  this computer; where you aren't yet, the app asks you to sign in.
- For dictation only, the Swift that comes with Xcode or its Command Line Tools. Without it the app is built without
  dictation.

The engine is built from its own repository, checked out beside this one:

```sh
git clone https://github.com/murmello/murmello-engine.git
git clone https://github.com/murmello/murmello.git

cd murmello-engine
npm ci
npm run build -w drivers        # the drivers the engine runs agents with
npm run build -w cli            # the command line
(cd engine && cargo build)      # the engine

cd ../murmello
npm ci
npm run dev -w desktop          # the app, reloading as its sources are saved
```

A run from the sources uses the engine built in that checkout (`MURMELLO_ENGINE_CHECKOUT` names another folder), keeps
its data apart from an installed engine's, and never touches one.

## Layout

| Folder      | What it holds                                                                            |
| ----------- | ---------------------------------------------------------------------------------------- |
| `desktop/`  | The app: its interface (React), and the shell that hosts it (Electron).                  |
| `client/`   | An agent's conversation as an app holds it, in TypeScript.                               |
| `contract/` | The engine's API as this app was written against it, taken from the engine's repository. |
| `docs/`     | How the parts fit: start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).              |

## The repositories

| Repository                                                     | What it holds                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| murmello                                                       | The desktop app: this repository.                                        |
| [murmello-engine](https://github.com/murmello/murmello-engine) | The engine, its drivers, its command line, and the API the apps use.     |
| murmello-ios                                                   | The iPhone app. Its repository opens when the app is ready to be public. |

## Contributing

Contributions are welcome. Every change comes in as a pull request and lands once a maintainer has approved it; see
[CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

Apache License 2.0, see [LICENSE](LICENSE). The Murmello name and logo are not covered by it; see
[TRADEMARKS.md](TRADEMARKS.md).
