# Effect module index: UI (components, views, routing, kit)

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/ai/McpApps` | Serves interactive views from MCP servers with the MCP Apps extension. |  |
| `effect/ui/Command` | Commands are the side effects a component asks the runtime to run. |  |
| `effect/ui/Component` | A component is a value: Schemas for its props, Model, messages and events, plus pure `init`, `update` and `view` functions. |  |
| `effect/ui/Feature` | Features are components a parent refers to by service instead of by value, so the implementation can be swapped with a Layer. |  |
| `effect/ui/Head` | The host-neutral part of a component's head: the title, title templates, and the fold that turns a tree of entries into one value. |  |
| `effect/ui/MessageLog` | The message log: a development and test hook the runtime calls once per `update` and at every lifecycle step of every instance. |  |
| `effect/ui/Mount` | Mounts are the work an element starts with its host node, such as drawing on a canvas or measuring a box. |  |
| `effect/ui/Query` | A keyed data cache. |  |
| `effect/ui/QueryPersistence` | Persists `persist: true` query Successes to a `KeyValueStore` and restores them into the next cache so reloads show the last data while refetching, including offline. |  |
| `effect/ui/Renderer` | The renderer: mounts a component tree on a `Host` and keeps it in step with each instance's Model. |  |
| `effect/ui/Route` | Route definitions: a flat union of routes, each a path template with `params` and `search` Schemas, plus a parser and a printer that agree. |  |
| `effect/ui/Router` | The `Router`: the current URL as a route value, its changes, and the navigation Commands. |  |
| `effect/ui/RouterStack` | A screen stack on the Router: each history entry is a screen, and the screens of earlier entries stay mounted under the current one. |  |
| `effect/ui/Subscription` | Subscriptions are keyed Streams an instance runs while it asks for them. |  |
| `effect/ui/UiAtom` | Shares effect's Atoms with components, as providers of shared state. |  |
| `effect/ui/UiHttpApi` | Queries and Commands defined from an `HttpApi` endpoint. |  |
| `effect/ui/UiRpc` | Queries and Commands defined from an RPC in an `RpcGroup`. |  |
| `effect/ui/UiSchema` | Schemas for UI values that are built often and must stay cheap to build. |  |
| `effect/ui/UiStruct` | Functions over plain structs, such as a Model or a struct inside one. |  |
| `effect/ui/Validation` | Field validation for forms: Foldkit's rules, with each field's state derived from what the user did instead of stored. |  |
| `effect/ui/View` | Views are values: a tree of element, text and child nodes that a component's `view` returns and a host renders. |  |
| `effect/ui/Virtualizer` | The arithmetic behind a virtual list: which items to render as the list scrolls, how much room to leave for the others, and where a scroll request puts the viewport. |  |
| `effect/ui/html/BrowserHost` | The browser host for `effect/ui`: mounts a component tree into an element of a real document. |  |
| `effect/ui/html/BrowserRouter` | The browser's Router: `window.history` behind the `effect/ui` Router contract, plus link interception, scroll, route-change announcements and focus. |  |
| `effect/ui/html/Canvas` | A `<canvas>` drawn from data: the view lists shapes, and the canvas shows them. |  |
| `effect/ui/html/Html` | The HTML element vocabulary for `effect/ui`: element names on `h`, typed events with plain payloads, controlled properties, and refs typed by tag. |  |
| `effect/ui/html/HtmlCommand` | The HTML Commands: element ref operations (`focus`, `blur`, `scrollIntoView`, `measure`, `select`, `requestSubmit`, `showPicker`, `waitForAnimations`) and `waitForPaint`. |  |
| `effect/ui/html/HtmlFiles` | Pick files, read a `File` or `Blob` with interruption support, and request downloads of files the app creates. |  |
| `effect/ui/html/HtmlHead` | The HTML vocabulary's head: meta and link tags, inline styles, JSON-LD blocks, and the `lang`, `dir`, `class` and `data-*` attributes of `<html>` and `<body>`, on top of the host-neutral `Head.title` and `Head.titleTemplate`. |  |
| `effect/ui/html/HtmlHydrate` | Hydration: mounts a component tree over the HTML `HtmlServer.renderToHtml` rendered of it, adopting the server's nodes and the Model each instance rendered with. |  |
| `effect/ui/html/HtmlImages` | The image loader, for loading an image the page doesn't show yet. |  |
| `effect/ui/html/HtmlKeyboard` | Pure keyboard helpers over `Html.KeyPayload`: turn a table of single-key shortcuts into a handler for `HtmlSubscription.onDocument` or an element's `keydown` handler. |  |
| `effect/ui/html/HtmlMount` | Mounts that follow one element of the page, as opposed to `HtmlSubscription`'s, which follow the whole page. |  |
| `effect/ui/html/HtmlScheduler` | A Scheduler for the browser, which keeps fiber work from holding up the page's rendering and input. |  |
| `effect/ui/html/HtmlServer` | Server rendering for `effect/ui`: renders a component tree to HTML that `HtmlHydrate.hydrate` hydrates. |  |
| `effect/ui/html/HtmlServerHttp` | Serves a routed `effect/ui` app's pages through `HttpRouter`, with `HtmlServer.renderToHtml` doing the rendering. |  |
| `effect/ui/html/HtmlServerVite` | A Vite plugin that renders an `effect/ui` app on the server in `vite dev` and prerenders its pages in `vite build`. |  |
| `effect/ui/html/HtmlSubscription` | The Subscriptions to the page, as opposed to one element's events: `onDocument` for a game's arrow keys or a press outside a popup, `shortcuts` for a table of keyboard shortcuts, `keySequences` for one with multi-key rows such as `g` then `l`, `onCustomEvent` for a `CustomEvent` dispatched on the document, `onWindow` for the window's focus, scroll and resize, `onAnimationFrame` for animation, `onMediaQuery` for CSS media queries, `onVisibility` for tab visibility, and `onConnectivity` for network connectivity. |  |
| `effect/ui/html/Markdown` | Markdown documents as data, and the fold that renders them with `h`. |  |
| `effect/ui/html/MarkdownParser` | Parses Markdown source into a `Markdown.Document`, with no dependencies. |  |
| `effect/ui/html/MarkdownVite` | A Vite plugin that compiles imported `.md` files at build time into document modules, so no parser ships to the browser. |  |
| `effect/ui/html/testing/BrowserCase` | Mounts a `Case` in a real document, as the workbench page of `DevToolsVite.plugin` does. |  |
| `effect/ui/html/testing/HtmlLocator` | Locates elements by ARIA role and accessible name, computed from tags and attributes, so a test finds elements the way assistive technology does. |  |
| `effect/ui/html/testing/HtmlPlay` | `Play` with the HTML vocabulary: steps that send what the browser host sends for each user action, and assertions on fields. |  |
| `effect/ui/html/testing/HtmlScene` | `Scene` with the HTML vocabulary: steps that send what the browser host sends for each user action, and assertions on fields. |  |
| `effect/ui/html/testing/Ssr` | Server rendering tests: render a tree on the server, hydrate it in a fresh document, and check that hydration adopted what the server rendered. |  |
| `effect/ui/html/testing/TestAnimationFrames` | A fake `HtmlSubscription.AnimationFrames` for whole-app tests, so a test fires animation frames without a window, in Node too. |  |
| `effect/ui/html/testing/TestFiles` | A fake `HtmlFiles.Files` for whole-app tests, so a test decides what the user chooses in each file picker, and inspects download requests, without a document, in Node too. |  |
| `effect/ui/html/testing/TestGlobalEvents` | A fake `HtmlSubscription.GlobalEvents` for whole-app tests, so a test fires document and window events without a document, in Node too. |  |
| `effect/ui/html/testing/TestHtmlHost` | A test `Html.Host` that tracks focus on `TestHost` and sends focus events. |  |
| `effect/ui/html/testing/TestImages` | A fake `HtmlImages.Images` for whole-app tests, so a test decides how each image load settles, without a document, in Node too. |  |
| `effect/ui/html/testing/TestMediaQueries` | A fake `HtmlSubscription.MediaQueries` for whole-app tests without a window. |  |
| `effect/ui/kit/Accordion` | A set of panels, each under a heading with a button that shows and hides it, such as the questions of a FAQ. |  |
| `effect/ui/kit/AlertDialog` | A modal dialog that interrupts the user with something they must answer before going on, such as confirming that a draft is discarded. |  |
| `effect/ui/kit/Autocomplete` | An input that suggests completions from a list as the user types, and keeps whatever text the user enters. |  |
| `effect/ui/kit/Avatar` | A user's picture with a fallback, such as initials or an icon, while the picture loads or if it fails. |  |
| `effect/ui/kit/Button` | A native button that can stay focusable while disabled. |  |
| `effect/ui/kit/Calendar` | A controlled calendar for picking a date, showing one month or several consecutive months. |  |
| `effect/ui/kit/Checkbox` | A controlled checkbox. |  |
| `effect/ui/kit/CheckboxGroup` | Shares one list of ticked values among the checkboxes inside it, and lets a parent checkbox tick or untick all of them. |  |
| `effect/ui/kit/Collapsible` | A panel that a button shows and hides, such as a section of settings or the answer to a question. |  |
| `effect/ui/kit/Combobox` | An input that filters a list of options as the user types, and picks one or more of them. |  |
| `effect/ui/kit/ContextMenu` | A menu that opens at the pointer on a right click, or after a long press on a touch screen, over an area of the page. |  |
| `effect/ui/kit/DateField` | A controlled text input for a calendar date. |  |
| `effect/ui/kit/DatePicker` | A headless date input with a popup calendar, built on `DateField` and `Calendar`. |  |
| `effect/ui/kit/Dialog` | A popup that opens on top of the page and asks for the user's attention, such as a form, a confirmation or a detail view. |  |
| `effect/ui/kit/DirectionProvider` | Tells the components inside it which way the text runs, so a control whose keys follow the reading direction, such as a one-time code field's Left and Right arrows, moves the right way in a right-to-left layout. |  |
| `effect/ui/kit/Dismissal` | Lets custom widgets share Dialog's dismissal stack. |  |
| `effect/ui/kit/Drawer` | A panel that slides in from an edge of the screen, such as a bottom sheet or a navigation drawer, and is swiped away. |  |
| `effect/ui/kit/Field` | Groups a form control, or a group of them, with its label, description and error message, and reports whether the control is invalid, touched or focused on each of them. |  |
| `effect/ui/kit/Fieldset` | Groups several fields under one legend, such as a company field and a tax id field under "Billing details", and disables all of them at once. |  |
| `effect/ui/kit/FileDrop` | A headless file drop zone and picker trigger with shared `accept`, `multiple` and `maxSize` filtering, drag-over state, and `Picked` / `Rejected` events. |  |
| `effect/ui/kit/Form` | A form that moves focus to its first invalid control after a submit, so a keyboard or screen reader user lands on the error without looking for it. |  |
| `effect/ui/kit/Input` | A native text input whose value lives in the caller's Model. |  |
| `effect/ui/kit/ListNavigation` | Moves an index across a list of items in response to arrow keys, `Home` and `End`, respecting orientation, text direction and looping. |  |
| `effect/ui/kit/Menu` | A button that opens a list of actions, links, checkbox and radio items, and submenus. |  |
| `effect/ui/kit/Menubar` | A row of menus, such as File, Edit and View along the top of an editor, that the arrow keys move through as one control. |  |
| `effect/ui/kit/Meter` | A meter that shows a measurement within a known range, such as disk usage or a battery level, whose value lives in the consumer's Model. |  |
| `effect/ui/kit/NavigationLinks` | A navigation landmark with a list of links, where the link to the page being shown is marked as the current one. |  |
| `effect/ui/kit/NavigationMenu` | A navigation landmark whose triggers open panels of links, shown one at a time in a shared popup next to the trigger. |  |
| `effect/ui/kit/NumberField` | A controlled input for a number, with stepper buttons and an area to drag across. |  |
| `effect/ui/kit/OTPField` | A one-time code field: a row of one-character inputs for a verification code, which move focus as the user types, take a pasted or autofilled code whole, and submit it as one form value. |  |
| `effect/ui/kit/Popover` | A popup anchored to a trigger, for content the user asks for and can act on, such as a filter form, a profile card or a list of notifications. |  |
| `effect/ui/kit/Positioning` | Places a popup against an anchor element, keeps it inside a boundary, and reports where it ended up. |  |
| `effect/ui/kit/PreviewCard` | A card that shows a preview of what a link leads to while the link is hovered or focused with the keyboard. |  |
| `effect/ui/kit/Progress` | A progress bar for a task that takes a while, whose value lives in the consumer's Model. |  |
| `effect/ui/kit/RadioGroup` | A controlled group of radio buttons. |  |
| `effect/ui/kit/RangeCalendar` | A controlled calendar for picking a range of dates, built on `Calendar`, showing one month or several consecutive months. |  |
| `effect/ui/kit/ScrollArea` | A native scroll container with custom scrollbars, overflow state, and edge-fade CSS variables. |  |
| `effect/ui/kit/Select` | A button that opens a list of options, showing the selected one. |  |
| `effect/ui/kit/Separator` | A horizontal or vertical divider between sections of content. |  |
| `effect/ui/kit/Slider` | A controlled slider with one thumb or several. |  |
| `effect/ui/kit/Sortable` | Tracks pointer drags within and between lists, including lists rendered by separate components. |  |
| `effect/ui/kit/SortableGroup` | Headless lists that support moving rows within and between lists by pointer, keyboard or handle taps, including into empty lists. |  |
| `effect/ui/kit/SortableList` | A headless list reordered by dragging rows or activating handles. |  |
| `effect/ui/kit/Swipe` | Adds swipe-to-dismiss behavior to banners, notifications and list rows. |  |
| `effect/ui/kit/Switch` | A control that turns a setting on or off. |  |
| `effect/ui/kit/Tabs` | Tabs: a list of tabs, each showing one panel when it is active. |  |
| `effect/ui/kit/TimeField` | A controlled time input that formats and parses text for a locale. |  |
| `effect/ui/kit/Toast` | A stack of short notifications that the app posts to and that leave on their own after a timeout. |  |
| `effect/ui/kit/Toaster` | Toasts from code outside the component tree, such as an Effect service that reports a lost connection or a finished background sync. |  |
| `effect/ui/kit/Toggle` | A two-state button that is pressed or not, such as a bold button in a toolbar. |  |
| `effect/ui/kit/ToggleGroup` | A row of toggle buttons that share one value: the values of the pressed ones, such as text alignment in a toolbar. |  |
| `effect/ui/kit/Toolbar` | A row or column of controls, such as buttons, toggle groups, menus and a search input, that takes one stop in the Tab order and moves focus between its controls with the arrow keys. |  |
| `effect/ui/kit/Tooltip` | A popup that shows a short visual label for an element while it's hovered or focused. |  |
| `effect/ui/kit/Typeahead` | Matches typed prefixes against enabled items in a labelled list, with repeated-letter cycling. |  |
| `effect/ui/kit/VirtualGrid` | A grid that renders only the rows and columns near the visible part of its scroll container, and leaves room for the others so both scrollbars cover the whole grid. |  |
| `effect/ui/kit/VirtualKeyboard` | Tells where the software keyboard leaves the page visible, so content fixed to the bottom of the screen can sit above it. |  |
| `effect/ui/kit/VirtualList` | A list that renders only the items near the visible part of its scroll container, and leaves room for the others so the scrollbar covers the whole list. |  |
| `effect/ui/testing/Case` | A case is one state of a component, written as data: its props, and optionally a Model to start from, messages to send and a Layer to provide. |  |
| `effect/ui/testing/Locator` | Locators over a minimal structural tree, so one locator works on a story's view value and on `TestHost`'s rendered tree alike. |  |
| `effect/ui/testing/Play` | Play tests mount a component on `TestHost` and drive it as a user does, with the Scene's steps, while the runtime runs: children are real, Commands and Subscriptions run against the Layers the test provides, and the test resolves nothing by hand. |  |
| `effect/ui/testing/Scene` | Scene tests drive one component through its rendered view and assert on what it renders: pure, with no runtime, no Layers and no host. |  |
| `effect/ui/testing/Steps` | The steps every kind of test shares, and the data they work on. |  |
| `effect/ui/testing/Story` | Story tests drive `update` with messages and assert on the Model: pure, with no runtime, no Layers, no host and no view. |  |
| `effect/ui/testing/TestHost` | Runtime tests: mount a component tree on a plain-object host, drive it, and wait for it to settle. |  |
| `effect/ui/testing/TestQuery` | A test harness for `effect/ui/Query` with controllable host signals, fetch records, read-only entry views, and problem collection. |  |
