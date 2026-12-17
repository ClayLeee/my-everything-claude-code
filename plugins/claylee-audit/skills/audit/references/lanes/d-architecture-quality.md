# Lane D — architecture and code quality

Lane id `d-architecture-quality`, finding ids `D-<n>`.

Report structure that causes bugs or makes the next change risky, not taste. Each finding names the concrete cost (two copies that already disagree, a change that needs edits in five places, a module nobody can test).

## Duplication that already diverged

- The same API endpoint called inline in several places instead of through the API layer, with different error handling or parameters.
- Validation, formatting or mapping logic copied between features where the copies now differ (one trims, one does not; one checks a limit, one does not).
- Two components that render the same thing with different behaviour.

## Boundaries

- Components that fetch, transform, validate and render all at once (hundreds of lines, many effects); business rules buried in JSX/templates.
- Server data duplicated into client stores and kept in sync by hand.
- Circular imports, a "utils" module everything depends on, feature modules reaching into each other's internals.
- Wire formats leaking into the UI: raw API shapes used directly in many components, so one backend change touches all of them.

## Type safety (TypeScript projects)

- `any`, `as` casts and `!` assertions that hide a real mismatch (a value that can be `null` at run time, a union member not handled).
- Types that claim more than the server guarantees (a field typed required that the API can omit).

## Dead and misleading code

- Exports, props, branches and routes nothing reaches; feature flags that are always on or off; commented-out blocks.
- Names that say something other than what the code does; comments that contradict the code.

## Grep starting points

`fetch\(|axios\.|: any|as any|as unknown as|!\.|// TODO|// FIXME|eslint-disable|@ts-ignore|@ts-expect-error`
