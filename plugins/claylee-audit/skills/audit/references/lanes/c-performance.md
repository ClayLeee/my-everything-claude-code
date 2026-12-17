# Lane C — performance

Lane id `c-performance`, finding ids `C-<n>`.

Report only what a user would notice or what grows with data: a slow first load, a janky interaction, a page that slows down over time, a request storm. Micro-optimisations are not findings.

## Loading

- Routes not code-split; a heavy library (PDF, charts, editors, date libraries with all locales, icon packs imported whole) pulled into the entry bundle.
- Large images without sizes or lazy loading; fonts blocking render; many fonts or weights.
- Waterfalls: requests that could run in parallel awaited one after another; a page that needs N sequential round trips before it shows anything.

## Data fetching

- N+1: one request per list row; the same endpoint fetched by several components without shared caching; polling with no backoff or no stop when the tab is hidden.
- Unbounded lists fetched and rendered whole (no pagination or virtualisation where the list can reach hundreds of rows).
- Over-fetching a whole collection to show a count or one field.

## Rendering

- Expensive work in render (sorting, filtering, formatting big lists) without memoisation; derived state copied into state and synced with effects.
- Context or store updates that re-render the whole tree on every keystroke.
- Effects with missing or unstable dependencies that loop or refetch on every render.

## Leaks

- Intervals, listeners, observers, subscriptions and object URLs not cleaned up on unmount.
- Caches that grow without a limit.

## Grep starting points

`import .* from ['"](lodash|moment|pdfjs|pdfkit|chart|echarts|@?fullcalendar)|useEffect|setInterval|addEventListener|URL\.createObjectURL|\.map\(.*\.map\(|lazy\(|React\.lazy|defineAsyncComponent|refetchInterval|watch\(`
