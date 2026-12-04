# Contributing

## Before you push

```sh
npm ci
npm run check   # format, lint and type check, in seconds
```

The same check runs on every push and pull request.

## How the code is kept

- **One way to format.** Biome formats and lints TypeScript, JavaScript, JSON and CSS; rustfmt and Clippy hold the
  Rust. Don't argue with the formatter; change its settings in one place if something should change.
- **The contract is the boundary.** The interface and the desktop app reach the engine only through the API declared
  in `contract/`. A new capability is declared there first.
- **Code runs on the person's computer.** Nothing here may require an account, a server of ours or a network
  connection to work, other than the agents' own providers.
- **Small, readable parts.** A file does one thing. Comments say how and why the code behaves, not who asked for it.
- **No secrets and no personal data** in code, tests, fixtures or comments. They come from configuration or the
  environment.
- **Remove what your change makes unused.** No commented-out code, no debug scripts.

## Commits

Subjects are `feat(scope): summary` or `fix(scope): summary`, imperative, at most 72 characters. The body explains why.

## License

By contributing, you agree that your contribution is licensed under the Apache License 2.0, as section 5 of the
license states.
