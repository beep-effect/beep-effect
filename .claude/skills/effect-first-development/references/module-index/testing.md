# Effect module index: testing

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/doctest` | Runs TypeScript documentation examples as Vitest tests |  |
| `@effect/vitest` | Vitest integration for scoped Effect tests, shared layers, and property tests. | `@beep/test-runner` |
| `effect/Arbitrary` | Derives, samples, and checks generated values from Effect Schema. |  |
| `effect/ai/McpTest` | In-memory test client for `McpServer` registrations. |  |
| `effect/chat/ChatTest` | Testing tools for chat adapters and their consumers. |  |
| `effect/cluster/TestRunner` | The `TestRunner` module assembles the smallest cluster runtime useful in tests: `Sharding` backed by in-memory message storage, in-memory runner storage, no-op runner transport, and always-healthy runner checks. |  |
| `effect/http-api/HttpApiTest` | Tests `HttpApi` implementations through an in-memory generated client. |  |
| `effect/rpc/RpcTest` | In-memory test harness for RPC groups. |  |
| `effect/testing/Assert` | Assertions for Effect values and plain JavaScript data. |  |
| `effect/testing/Spy` | Spies record function calls and Effect executions for inspection in tests. |  |
| `effect/testing/TestClock` | Controllable `Clock` service for tests. |  |
| `effect/testing/TestConsole` | Provides a test implementation of the Effect `Console` service. |  |
| `effect/testing/TestSchema` | Provides helpers for testing Schema behavior. |  |
| `effect/testing/TestTerminal` | Provides scripted terminal input and captures displayed text for tests. |  |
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
| `effect/ui/testing/Case` | A case is one state of a component, written as data: its props, and optionally a Model to start from, messages to send and a Layer to provide. |  |
| `effect/ui/testing/Locator` | Locators over a minimal structural tree, so one locator works on a story's view value and on `TestHost`'s rendered tree alike. |  |
| `effect/ui/testing/Play` | Play tests mount a component on `TestHost` and drive it as a user does, with the Scene's steps, while the runtime runs: children are real, Commands and Subscriptions run against the Layers the test provides, and the test resolves nothing by hand. |  |
| `effect/ui/testing/Scene` | Scene tests drive one component through its rendered view and assert on what it renders: pure, with no runtime, no Layers and no host. |  |
| `effect/ui/testing/Steps` | The steps every kind of test shares, and the data they work on. |  |
| `effect/ui/testing/Story` | Story tests drive `update` with messages and assert on the Model: pure, with no runtime, no Layers, no host and no view. |  |
| `effect/ui/testing/TestHost` | Runtime tests: mount a component tree on a plain-object host, drive it, and wait for it to settle. |  |
| `effect/ui/testing/TestQuery` | A test harness for `effect/ui/Query` with controllable host signals, fetch records, read-only entry views, and problem collection. |  |
