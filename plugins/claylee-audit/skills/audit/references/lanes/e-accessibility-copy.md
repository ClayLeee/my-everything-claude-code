# Lane E — accessibility, i18n and copy

Lane id `e-accessibility-copy`, finding ids `E-<n>`.

## Accessibility (WCAG 2.2 AA as the bar)

- Interactive elements that are not buttons or links (`div onClick`, `span @click`) and cannot be reached or used by keyboard; custom widgets without the roles and keys their pattern needs (menus, tabs, comboboxes, dialogs).
- Form controls without an associated label; errors not tied to their field (`aria-describedby`, `aria-invalid`); a required field marked only by colour or an asterisk.
- Dialogs that do not trap and restore focus or cannot be closed with Escape; focus lost after a route change or after a list item is removed.
- Images and icons: meaningful images without `alt`, icon-only buttons without an accessible name, decorative images not hidden.
- Status that only colour conveys; text contrast likely under 4.5:1 (read the colour tokens); motion without `prefers-reduced-motion`.
- Live updates (toasts, async validation, results counts) not announced.
- Layouts that break at 320–390 px width or 200% zoom: fixed widths, horizontal overflow, text that cannot wrap (long names, URLs, IDs without `overflow-wrap`).

## i18n

Only if the project uses an i18n library; otherwise say so in `coverage` and skip this part.

- User-facing text not passed through the translate function (ignore CSS classes, event names, route paths, test ids).
- Keys present in one locale and missing in another; interpolation parameters that differ between locales.
- Strings built by concatenation that break word order in another language; plurals handled with `count === 1`.
- Dates, numbers and currency formatted by hand instead of with `Intl` or the library.

## Copy

- The same action or concept named differently on different screens (two words for "submit", two names for one status).
- Error messages that do not say what to fix (format, length, allowed characters).
- Raw backend or English text reaching a translated page (error codes, enum values, exception messages).

## Grep starting points

`onClick=|@click|role=|aria-|alt=|tabIndex|tabindex|<img|<svg|t\(|\$t\(|i18n|toLocale|Intl\.|overflow|white-space|min-width|w-\[`
