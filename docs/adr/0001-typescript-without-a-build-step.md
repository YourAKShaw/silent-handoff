# ADR 0001: TypeScript without a build step or runtime dependencies

- Status: accepted
- Date: 2026-12-19

## Context

The tool has two jobs. It is a demo that must run with one command on a fresh laptop, often while being recorded. It is also the seed of a check that will read real exports. Both favour a small install surface, typed code and nothing that can drift between a build and its source.

## Decision

- Write TypeScript using erasable syntax only (`erasableSyntaxOnly` in `tsconfig.json`) and run it with Node's built-in type stripping. Require Node.js 22.18 or newer, where stripping is on by default.
- Keep zero runtime dependencies. Use `node:test`, `node:util` `parseArgs`, `node:crypto` and `node:fs`.
- Pin TypeScript and Node types as dev dependencies for typechecking only.

## Consequences

- `npm run demo` works straight after unzipping, with no `npm install`.
- No `dist/` to rebuild or commit, so the code that runs is the code that was reviewed.
- Enums, namespaces and parameter properties are unavailable; plain objects and `as const` cover them.
- The package is not publishable to npm as-is: Node does not strip types inside `node_modules`. If it ever needs publishing, add a compile step to `dist/` then.

## Revisit when

- The tool must support Node versions older than 22.18.
- It is published as a library or a global CLI.
- CSV or database input adds a parser worth depending on.
