<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="desktop/assets/icon/icon-light.png">
    <img src="desktop/assets/icon/icon.png" width="144" height="144" alt="Murmello's icon: an m made of three pieces side by side">
  </picture>
</p>

<h1 align="center">Murmello</h1>

<p align="center">
  <b>Run coding agents, one or a fleet of them, on any machine of yours.</b>
</p>

<p align="center">
  <a href="https://github.com/murmello/murmello/actions/workflows/check.yml"><img src="https://github.com/murmello/murmello/actions/workflows/check.yml/badge.svg?branch=main" alt="The check on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache License 2.0"></a>
</p>

Murmello runs coding agents on your own machines: the computer in front of you, and any other Mac or Linux machine, over
SSH. Each machine runs an engine that starts its agents and keeps them running when you close the window or your
laptop sleeps. This is the desktop app: it shows the agents of every machine in one window, with what each one does and
what it waits for. It needs no account and no server of ours.

An agent is any coding agent with a command line, in a terminal of its own: Claude Code, Codex, Gemini CLI, OpenCode or
a command of yours.

> Murmello is in early development. No release is published yet: you run it from source. Expect things to move and break
> until the first release. Murmello Cloud, which some of this needs, isn't hosted anywhere yet, and its repository is
> private.

## What it does

- **An overview.** Every agent on every machine in one table: its state, the program it runs, its machine, its
  repositories and its branch.
- **Many agents at once.** Each works in a folder, or in a git worktree on a branch of its own, so several can work in
  one repository without getting in each other's way.
- **On any of your machines.** Add a machine over SSH and run agents there, beside the ones on this computer. They work
  on while your laptop sleeps.
- **One place for what needs you.** What the agents of every machine ask is gathered in _Needs you_.
- **Work that builds on work.** _Branch new agent_ starts one from another's work as it is now, before anything is
  committed. An agent can also be linked to another, to read its changes and nothing else of it.
- **Several repositories.** An agent in a sandbox can work in several at once, each to change or only to read, and ask you
  for another while it works. A list of them can be kept as a set.
- **An agent that leads others.** You can let a sandboxed agent see, start and message others. It can't answer or
  approve anything, and you can stop all it started. Off until you turn it on for that agent, and not yet tried with a
  real coding agent leading.
- **Its work beside it.** Next to an agent are its changes, with their diffs, commits and pushes, its terminals, its
  files, a web view of what it builds, its pull request and the issues of your tracker. The web view also opens what an
  agent serves on a machine reached over SSH, so far tried with a Linux one.
- **A Workspace agent.** A side chat that sees the agents on this computer and can direct them.
- **Your own sign-in.** Agents run signed in as you are on the machine they work on. A profile keeps settings and a
  sign-in of its own, so work and personal accounts stay apart.
- **From your phone.** An iPhone app, in testing now, reaches the same machines over SSH, with nothing in between, or
  through Murmello Cloud: every agent, what needs you, and its work.
- **Nothing lost by stopping.** An archived agent can be started again. It is removed after 30 days, unless its
  worktree still holds work that hasn't landed.
- **From the command line.** `murmello` makes, messages, reads and waits for agents, and serves the same as an MCP
  server, so scripts and other agents can run a fleet. It comes with the engine.

The engine can also confine an agent to its folder and hold its network traffic to the domains you allow. _New agent_
offers it, and a repository can set it for itself in `.murmello/sandbox.toml`. Where a machine has limits, _New agent_
says what they are and whose before you start. The app then shows what confines the agent
in its _Sandbox_ tab, and asks you there and in _Needs you_ when it wants to reach a new domain or its repository asks for
more. The [engine's README](https://github.com/murmello/murmello-engine#sandboxed-agents) describes the sandbox.

## With Murmello Cloud

The app is whole without it. With a Murmello Cloud server, which is in development, a computer can be reached with no port
open on it: under _Settings_, _This computer_, you paste a join code, name the computer and choose the most that your
other devices may do. What passes between them is encrypted, and the server can't read it. The page also shows the
limits that an organization set for the computer.

The same interface then runs in a browser. There you also:

- share an agent, by a link to watch or with a team, and let teammates start their own from it;
- let an agent lead others on more of your machines;
- set up environments to start machines from.

This app has no screen for those, and doesn't list the machines of your cloud account: it reaches other machines over
SSH. The browser, in turn, lists the servers an agent runs but can't open their pages yet.

Under _Settings_, _General_, a computer that joined can send its server a daily count of how many agents worked and how
many were sandboxed. It is off until you turn it on.

## How it fits together

```text
desktop app ──hosts──▶ interface ──contract API──▶ engine ──▶ coding agent
```

Each computer runs one engine. It starts the agents, keeps their conversations, terminals and files, and serves the
interface. It is a program of its own, in a repository of its own
([murmello-engine](https://github.com/murmello/murmello-engine)), installed, run and updated without the app. This
repository holds the app: one of the engine's clients, which reaches it only through the API the engine declares, at
the engine's loopback address. Closing the window stops no agent.

## Run it from source

There is no release to download yet. The app is developed and run on macOS so far; the engine also runs on Linux. You
need:

- Node 24 or later.
- Rust, through [rustup](https://rustup.rs). The toolchain the engine is built with is pinned, and installs itself on
  the first build.
- The coding agents you want to run, installed and signed in. `claude` is in the app's list from the start, and others
  are added to it in Settings.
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

## Make the Mac app

On a Mac with Apple silicon, with the same two checkouts and `npm ci` run in both:

```sh
npm run package -w desktop      # desktop/dist/mac/Murmello.app
```

The app carries the engine, which it installs in `~/.murmello` when there is none, and the dictation helper. The engine is
built from its checkout. `MURMELLO_ENGINE_RELEASE` names a folder with a built release of it instead, and the Linux builds
in that folder go in too, for the machines you add over SSH.

Without more, the app isn't signed and is for your own Mac. Two settings sign it for others. Neither is a secret: the
certificate and Apple's password stay in your keychain.

- `MURMELLO_SIGN_IDENTITY`: the name of your certificate, as `security find-identity -v -p codesigning` lists it:
  `Developer ID Application: …`.
- `MURMELLO_NOTARY_PROFILE`: the name under which `xcrun notarytool store-credentials` saved your Apple sign-in. The
  signed app is then also notarized.

## Layout

| Folder      | What it holds                                                                            |
| ----------- | ---------------------------------------------------------------------------------------- |
| `desktop/`  | The app: its interface (React), and the shell that hosts it (Electron).                  |
| `client/`   | An agent's conversation as an app holds it, in TypeScript.                               |
| `contract/` | The engine's API as this app was written against it, taken from the engine's repository. |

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
