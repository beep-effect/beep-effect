import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@": NodeURL.fileURLToPath(new URL("./src", import.meta.url)),
        "@beep/cli-kit/internal/CliLinks": NodeURL.fileURLToPath(new URL("./src/CliLinks.ts", import.meta.url)),
        "@beep/cli-kit/internal/CliLog": NodeURL.fileURLToPath(new URL("./src/CliLog.ts", import.meta.url)),
        "@beep/cli-kit/internal/CliLogger": NodeURL.fileURLToPath(new URL("./src/CliLogger.ts", import.meta.url)),
        "@beep/cli-kit/internal/CliTheme": NodeURL.fileURLToPath(new URL("./src/CliTheme.ts", import.meta.url)),
        "@beep/cli-kit/internal/ExitRequested": NodeURL.fileURLToPath(
          new URL("./src/internal/ExitRequested.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/Fmt": NodeURL.fileURLToPath(new URL("./src/Fmt.ts", import.meta.url)),
        "@beep/cli-kit/internal/HelpRouting": NodeURL.fileURLToPath(
          new URL("./src/internal/HelpRouting.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/ansi": NodeURL.fileURLToPath(new URL("./src/internal/ansi.ts", import.meta.url)),
        "@beep/cli-kit/internal/autoFormat": NodeURL.fileURLToPath(
          new URL("./src/internal/autoFormat.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/canPrompt": NodeURL.fileURLToPath(
          new URL("./src/internal/canPrompt.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/counts": NodeURL.fileURLToPath(new URL("./src/internal/counts.ts", import.meta.url)),
        "@beep/cli-kit/internal/declared": NodeURL.fileURLToPath(
          new URL("./src/internal/declared.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/diagnostics": NodeURL.fileURLToPath(
          new URL("./src/internal/diagnostics.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/displayWidth": NodeURL.fileURLToPath(
          new URL("./src/internal/displayWidth.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/failureTarget": NodeURL.fileURLToPath(
          new URL("./src/internal/failureTarget.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/fallbackAnswer": NodeURL.fileURLToPath(
          new URL("./src/internal/fallbackAnswer.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/fileSink": NodeURL.fileURLToPath(
          new URL("./src/internal/fileSink.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/format": NodeURL.fileURLToPath(new URL("./src/internal/format.ts", import.meta.url)),
        "@beep/cli-kit/internal/isExitCode": NodeURL.fileURLToPath(
          new URL("./src/internal/isExitCode.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/layout": NodeURL.fileURLToPath(new URL("./src/internal/layout.ts", import.meta.url)),
        "@beep/cli-kit/internal/linkScheme": NodeURL.fileURLToPath(
          new URL("./src/internal/linkScheme.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/linkTarget": NodeURL.fileURLToPath(
          new URL("./src/internal/linkTarget.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/logSafety": NodeURL.fileURLToPath(
          new URL("./src/internal/logSafety.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/provideBuilt": NodeURL.fileURLToPath(
          new URL("./src/internal/provideBuilt.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/renderAnsi": NodeURL.fileURLToPath(
          new URL("./src/internal/renderAnsi.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/renderDoc": NodeURL.fileURLToPath(
          new URL("./src/internal/renderDoc.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/renderGithubLog": NodeURL.fileURLToPath(
          new URL("./src/internal/renderGithubLog.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/renderMarkdown": NodeURL.fileURLToPath(
          new URL("./src/internal/renderMarkdown.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/renderPlain": NodeURL.fileURLToPath(
          new URL("./src/internal/renderPlain.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/scanAudience": NodeURL.fileURLToPath(
          new URL("./src/internal/scanAudience.ts", import.meta.url)
        ),
        "@beep/cli-kit/internal/splitFrame": NodeURL.fileURLToPath(
          new URL("./src/internal/splitFrame.ts", import.meta.url)
        )
      }
    }
  })
)
