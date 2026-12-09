# @murmello/contract

The Murmello engine's API as this app was written against it: its routes and their schemas, the contract's version,
what an app asks through the engine's command, and the client that reaches an engine with it.

This folder is a copy. The contract is declared in the engine's repository
([murmello-engine](https://github.com/murmello/murmello-engine), `contract/`), and kept here so the app builds and is
checked without the engine's sources. Don't edit it here: change it there, then take it.

```sh
npm run contract:take                 # from the engine's checkout beside this one
npm run contract:take -- <folder>     # from the engine's checkout in another folder
```

`source.json` says which commit of the engine's repository the copy is as of. The version in `src/version.ts` is what
this app needs of an engine: the app checks it against what an engine speaks before using it.
