# Lane A — correctness, error handling, concurrency

Lane id `a-correctness`, finding ids `A-<n>`.

## Logic and boundaries

- Off-by-one, inverted conditions, `&&`/`||` mix-ups, `==` coercion, falsy checks that reject `0` or `""` (`if (!amount)`).
- Number handling: money as floats, `parseInt` without radix or on `"1e3"`, `Number("")` is 0, missing upper bounds (an amount that overflows a 32-bit integer on the server), negative values, `NaN` reaching the payload.
- Dates: `new Date("2026-02-30")` rolls over silently, time zones (local midnight vs UTC), month index off by one, ranges where end < start, leap days.
- Strings: full-width digits and letters, leading/trailing spaces, zero-width characters, very long input without a limit, input normalised in one place but not in another.
- Forms: a schema that marks a field required in the UI but accepts it empty, validation that runs on "next" but not on "submit" (or the reverse), defaults that send a value the user never chose, a field hidden by a condition but still submitted.

## Errors and resilience

- `await` without `try`, promises never awaited, `.catch` that swallows and leaves the UI waiting forever.
- Error states: a 4xx/5xx response the page treats as success, a generic toast where a field-level message is possible, a retry that resends a non-idempotent request, an error that leaves a button disabled.
- Loading/empty/error: each data view has all three; a missing one shows stale or wrong data.
- Navigation away mid-request (unmounted component setting state, a response for an old route applied to the new one).

## Concurrency and state

- Double submit: a submit button that stays enabled while the request runs, no idempotency key, a mutation that can run twice from a double click or Enter key.
- Races: two requests in flight where the slower, older one wins; search-as-you-type without cancellation; optimistic updates not rolled back on failure.
- Stale data after a mutation: cache not invalidated, a list that does not refresh, two tabs editing the same record with no conflict handling (a 409 shown as a dead end).
- State that survives where it should not: a previous user's data after logout, a draft from another record, a form not reset between steps.

## Grep starting points

`parseInt|parseFloat|Number\(|toFixed|new Date\(|\.catch\(|catch \{|disabled=|isPending|isLoading|onSubmit|mutate\(|useEffect|setTimeout|AbortController`
