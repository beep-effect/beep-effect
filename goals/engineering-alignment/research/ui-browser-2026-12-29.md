# Shared controls in Chromium 159

The development build of OIP loaded the workspace CSS and components in a
fresh Chromium profile. A temporary route exercised the controls that the
home page does not use. The route and profile were removed after the checks.

## Dialog and controls

- A shared Button opened a named Dialog in the browser top layer. The first
  action received focus. Tab cycled through the footer, close button and first
  action. The panel scrolled 420 px to the footer while the page stayed at
  zero. Root overflow changed from hidden back to visible on dismissal.
- Escape, a close control and an outside press returned focus to the trigger.
  The outside press used a narrow window.
- A required email and multiline notes field blocked empty input and preserved
  a line break in FormData. The email field exposed the autocomplete hint.
- Emulating reduced motion stopped the spinner animation. Forced colors gave
  keyboard labels a one-pixel solid outline.

## Contact form

The browser blocked requests to the contact endpoint and provider. A synthetic
fetch response held the form pending. Two consecutive requestSubmit calls
produced one intercepted request, disabled the action and displayed the sending
status. Resolving it with HTTP 202 displayed the receipt.

In light and dark modes the sampled name field, message field and submit button
retained their computed text, background and border colors, padding, line height,
font size, corner radius and height. At 1120 px the original 231 px name field
overflowed its 196.5 px column. The shared input fit the column. At 390 px the
name and email controls occupied their 285 px columns without page overflow.
Both versions serialized the same eight keys, including website and submittedAt.

## Stored preferences

With a valid OIP value and a conflicting legacy value, OIP won. With only
mui-mode set to dark, the page chose dark and copied it to oip-theme-mode.
One toggle changed both to light, updated the action label and survived reload.

These checks cover the development build. They do not establish packaged
behavior, first paint before hydration, blocked storage, browser autofill,
or parity across the other applications.

## Logical padding in shared controls

Chromium 159 rendered static React markup with Tailwind CSS compiled from
the controls’ class names. All 12 cases exchanged left and right padding
when the document direction changed. The cases covered both icon positions
on default, small, extra-small and large buttons and badges, plus a table
header and cell containing a checkbox. Both table elements had 8 px of
padding at the start and none at the end in each direction.

This isolated check covers computed styles before hydration. It does not
exercise application navigation or the packaged build.

## Contact form hydration on 30 December

Chromium 159 loaded the server-rendered contact form and the OIP stylesheet
in an isolated page. The test typed a name before loading the client bundle.
At 390 and 1120 px, in both text directions, hydration kept the focused
control, its value and the field IDs. Six textboxes were accessible. The
document fit the viewport.

Tab from the message field and Enter submitted the form. While the intercepted
POST was pending, two more submit attempts produced no second request. The
four cases covered both a synthetic 202 receipt and a 400 rejection. No
request reached a provider. This checks the component in isolation. It leaves
full-page navigation and browser autofill untested.

The OIP contact form suite repeats the early edit against server markup,
checks the outgoing JSON and verifies that rejection preserves the draft,
enables another submission and offers the direct email link.
