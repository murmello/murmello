# Architecture

## One engine per computer

Each computer runs one Murmello engine. It is that person's server: it starts the coding agents, keeps their
conversations, terminals and files, and serves the interface. The desktop app hosts the interface and starts the engine;
nothing in this repository needs an account or a server elsewhere.

```text
desktop app ──hosts──▶ interface ──contract API──▶ engine ──driver──▶ coding agent (the person's own install)
```

## The parts

- **engine** runs agents, owns their state and serves the contract API on the local machine.
- **drivers** speak each coding agent's own protocol (its app server, its SDK or its stream), using the agent installed
  and signed in by the person. A driver translates; it never stores or handles the agent's sign-in.
- **contract** declares the API between the apps and the engine, with a conformance suite any engine must pass.
- **ui** is the interface. It knows the engine only through the contract.
- **desktop** is the shell: window, menus, the engine's lifecycle and the operating system's permissions.

## What lives elsewhere

Murmello's hosted services (accounts, cloud machines, sync between a person's devices) are a separate, private codebase.
They build on this one through the same contract; nothing here depends on them.
