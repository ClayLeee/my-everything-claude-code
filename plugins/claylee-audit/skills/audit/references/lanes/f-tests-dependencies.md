# Lane F — tests and dependencies

Lane id `f-tests-dependencies`, finding ids `F-<n>`.

## Tests that cannot fail

- Assertions on a mock's own return value; `expect(x).toBeDefined()` where `x` is always defined; snapshot tests of trivial output.
- Absence checks (`queryBy…` + `not.toBeInTheDocument()`, `not.toHaveBeenCalled()`) with no earlier assertion proving the code path ran.
- Tests that wait for nothing (`findBy` on an element already present) or pass because of timing.
- Tests whose name says one thing and whose assertions check another.

## Gaps

- Critical paths with no test at all: checkout or payment submission, login/logout, permission checks, money and date calculations, form validation that guards a server call.
- Bugs the code visibly worked around (a special case, a retry, a guard) with no test pinning the behaviour.
- Error branches never exercised (4xx/5xx handling, offline, empty states).

Name each gap by the function or component and the behaviour that is unguarded.

## Dependencies

- If `.audit-input/dependency-audit.json` exists, summarise its advisories by severity and say which reach runtime code.
- Packages pinned to versions with known breaking bugs, multiple copies of the same library, abandoned packages for security-sensitive work (sanitising, crypto, auth).
- Runtime code importing dev-only packages, or the reverse.
- `package.json` ranges that let a lockfile-less install pull a different major.

## Grep starting points

`\.test\.|\.spec\.|describe\(|it\(|test\(|expect\(|vi\.mock|jest\.mock|toBeDefined|not\.toBeInTheDocument|not\.toHaveBeenCalled`
