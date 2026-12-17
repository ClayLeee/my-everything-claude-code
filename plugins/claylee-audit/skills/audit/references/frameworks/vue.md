# Vue-specific checks

Apply these within your own lane.

- **Reactivity:** destructuring a `reactive` object or props (loses reactivity) without `toRefs`; replacing a `reactive` object wholesale; `ref` values used without `.value` in script; mutating props; arrays/objects mutated in a way the version in use does not track.
- **Computed vs watch:** a `watch` that only derives a value (should be `computed`); computed properties with side effects; watchers without `immediate` where the first value matters; deep watchers on large objects; watchers and `setInterval` not stopped (`onUnmounted`, `onScopeDispose`).
- **Templates:** `v-html` sources; `:href`/`:src` bound to data without a scheme check; `v-if` with `v-for` on the same element; `:key` using the index on lists that reorder; `v-model` on a prop.
- **Components:** emitted events not declared in `defineEmits`; props without types or validators where wrong input breaks rendering; `provide`/`inject` used as a global store without reactivity.
- **Forms (VeeValidate, FormKit or hand-written):** schema and UI disagreeing on required fields; validation on blur only, so a submit with untouched fields passes; values normalised on display but sent raw.
- **State (Pinia/Vuex):** stores holding server data without invalidation; state not reset on logout; actions that swallow errors.
- **Router:** `beforeEach` guards that check auth on the client only or miss child routes; navigation guards that never call `next` in one branch (Vue Router 3); params parsed without validation.
- **Nuxt (if present):** runtime config secrets exposed through `public`; `useFetch`/`useAsyncData` keys colliding between pages; personal data rendered on the server and cached.
