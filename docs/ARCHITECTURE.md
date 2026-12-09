# Architecture

## The app and the engine

Each computer runs one Murmello engine. It is that person's server: it starts the coding agents, keeps their
conversations, terminals and files, and serves the interface. The engine is a program of its own, in a repository of
its own ([murmello-engine](https://github.com/murmello/murmello-engine)), installed, run and updated without any app.
This repository holds the desktop app, which hosts the interface and is one of the engine's clients. Nothing here
needs an account or a server elsewhere.

```text
desktop app ──hosts──▶ interface ──contract API──▶ engine ──driver──▶ coding agent (the person's own install)
```

The dependency runs one way: the app knows the engine through the API the engine declares, and the engine knows no
app. How the engine works (who may ask it what, how it keeps conversations, worktrees and folders, which coding agent
runs) is said in the engine's own architecture note.

## The parts

- **desktop** is the app. Its interface (`desktop/src`, React) knows the engine only through the contract, which it
  reaches at the engine's loopback address. Its shell (`desktop/shell`, Electron) holds the window and menus, finds the
  engine or starts it through the engine's own command (so closing the window stops no agent), and adds the engine's
  token to the interface's requests on their way out, so the page never holds it.
- **client** is an agent's conversation as an app holds it, on top of the contract's client.
- **contract** is the engine's API as this app was written against it: the routes and their schemas, the contract's
  version, what an app asks through the engine's command, and the client that reaches an engine with it. It is a copy
  of the engine repository's `contract/`, so the app builds and is checked without the engine's sources, and it is
  never edited here. A change is made in the engine's repository and taken with `npm run contract:take`;
  `contract/source.json` says which commit the copy is as of.

## The engine the app uses

The packaged app uses the engine installed for the person, under `~/.murmello`: it runs `murmello engine start` when
it finds none running, and where none is installed it installs the release it carries, with that release's own
installer, the same way a person installs the engine without the app. Nobody supervises the engine; the app looks
every few seconds and starts it again when it is gone.

A run from the sources uses the build in the engine's checkout, expected beside this one
(`MURMELLO_ENGINE_CHECKOUT` names another folder). It gives that engine a data folder of its own and never looks at an
installed engine, so its agents are never the installed engine's.

## Versions

The contract has a version of its own (`contract/src/version.ts`): a generation, which changes only when an app
built for the last one would break, and a revision, which counts what was added since. The copy here states what this
app needs, and an engine states what it speaks.

The app checks before it uses an engine (`engineFit`): the engine is too old when it states no contract, an earlier
generation, or this generation at an earlier revision than the app was built on; too new when it states a later
generation. The app says so on the machine's card and doesn't use that engine; one too old it offers to update, with
the release the app carries, at the person's word.

## Other machines

The app reaches other machines over the person's own SSH (their keys, their SSH config, a name on their private
network). A machine that doesn't know those keys is signed in to once with the person's password there, which adds a
key of the app's own to it (`desktop/shell/machine-key.ts`); the app keeps no password. Over SSH the shell
(`desktop/shell/machines.ts`) does what it does on this computer: it asks the engine installed there what it is and
whether it runs (`murmello engine status`), and starts it when it doesn't (`murmello engine start`), so agents there
run on when the app disconnects. Where no engine is installed, it sends the release the app carries and runs that
release's installer there, for a kind of computer the release has a build for. It then forwards a loopback port here
to that engine's, and adds to the interface's requests the token that engine wrote for other computers
(`remote.json`), never its owner's. Nothing listens on a network, and each agent's requests go to the engine of the
machine it runs on.

What other computers may do on a machine is that machine's own setting, kept by its engine and set on its card in the
Machines screen.

## Dictation

The reply box takes dictation with the speech recognizer macOS keeps on the computer (SpeechAnalyzer, macOS 26 and
later): no service, no key, and no sound leaves the machine. The interface opens the microphone and hands its sound to
the shell, which runs a small Swift helper for one dictation (`desktop/native/dictation`, built by
`desktop/scripts/build-dictation.mjs` with the Swift of Xcode or its Command Line Tools) and passes on the words it
hears: unsettled ones as they come, which the box shows in grey, and settled ones, which become the draft's text. The
helper never opens the microphone and that recognizer needs no speech recognition permission, so the app's own
permission to hear the microphone is the only one there is, and the helper needs no bundle or entitlement of its own.

## What lives elsewhere

The engine, its drivers, its command line and the contract's source are in the engine's repository. Murmello's hosted
services (accounts, cloud machines, sync between a person's devices) are a separate, private codebase. They build on
the engine through the same contract; nothing here depends on them.
