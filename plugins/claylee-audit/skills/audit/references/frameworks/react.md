# React-specific checks

Apply these within your own lane.

- **Effects:** dependency arrays that omit a used value (stale closure) or include an object/function recreated every render (loop); effects that only copy props or query data into state; missing cleanup for subscriptions, timers, `AbortController`; async effects that set state after unmount or for an outdated request.
- **Keys:** array index as `key` in lists that reorder, filter or insert; keys that are not unique; a `key` change used to reset state by accident.
- **State:** state mutated in place (`arr.push`, `obj.x =`) then set; derived values stored as state; state lifted so high that every keystroke re-renders a page; `useState(props.x)` that never follows later props.
- **Forms (React Hook Form or similar):** `defaultValues` that change after mount without `reset`; fields registered conditionally and still validated or submitted; `watch` in render causing full re-renders; schema and UI disagreeing on required fields.
- **Server state (TanStack Query, SWR, RTK Query):** query keys missing a parameter the fetch uses (wrong data shown from cache); mutations without invalidation of the lists they change; `enabled` conditions that never become true; retries on non-idempotent requests.
- **Raw HTML:** `dangerouslySetInnerHTML` sources; `href` built from data without a scheme check.
- **Rendering cost:** context values created inline (`value={{…}}`) at the top of the tree; large lists without virtualisation; `React.memo` defeated by inline callbacks where it matters.
- **Router:** loaders/guards that check auth on the client only; `navigate` in render; params parsed without validation.
- **Next.js (if present):** secrets reaching client components, `"use client"` pulling server-only code, data fetched in client components that could be server-rendered, missing `revalidate`/cache settings on personal data.
