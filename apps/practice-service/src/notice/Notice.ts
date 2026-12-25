/**
 * The daily notice: how many questions wait for the attorney today, emailed
 * from the attorney's mailbox to itself at most once a day.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { ReviewItem } from "@beep/law-practice-domain";
import { makeNoticeMailboxLayer, NoticeClaudeLink, NoticeMailboxConfig } from "@beep/law-practice-server/NoticeMailbox";
import {
  DailyNotice,
  DailyNoticeLive,
  DailyNoticeOutcome,
  docketDayInZone,
} from "@beep/law-practice-use-cases/DailyNotice";
import { DigestSelection, QuestionQueue, QuestionQueueLive } from "@beep/law-practice-use-cases/QuestionQueue";
import { ReviewItemStore } from "@beep/law-practice-use-cases/ReviewItemStore";
import { loadM365AppOnlyEnv, M365AppOnlyConfigInput, M365MailAddress } from "@beep/m365";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { runWith } from "../Run.ts";
import type { NoticeClaudeFolder } from "@beep/law-practice-server/NoticeMailbox";
import type { AnswerLog } from "@beep/law-practice-use-cases/QuestionQueue";
import type { M365 } from "@beep/m365";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { ReviewNoticeConfig } from "../hub/Config.ts";

/**
 * Prefix of the notice's mailbox settings: `PRACTICE_REVIEW_NOTICE_TENANT_ID`,
 * `_CLIENT_ID`, `_CERT_THUMBPRINT_SHA256`, `_CERT_PRIVATE_KEY` and `_MAILBOX`.
 *
 * **Example** (Name a notice setting)
 *
 * ```ts
 * import { NOTICE_ENV_PREFIX } from "@/notice/Notice"
 *
 * console.log(`${NOTICE_ENV_PREFIX}_MAILBOX`) // "PRACTICE_REVIEW_NOTICE_MAILBOX"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const NOTICE_ENV_PREFIX = "PRACTICE_REVIEW_NOTICE";

const REVIEW_QUESTIONS_PROMPT = "Walk me through my waiting review questions.";

/**
 * Send today's notice if one is due: count the questions the digest selects
 * for today in the given time zone, then send at most one notice for the day.
 *
 * **Gotchas**
 *
 * The Claude Code link types the review request into the review folder; the attorney presses Enter to send. The MCP server is registered at user scope, so that folder’s CLAUDE.md supplies the walkthrough rules while the queue remains reachable.
 *
 * **Example** (Reference the notice program)
 *
 * ```ts
 * import * as DateTime from "effect/DateTime"
 * import * as Effect from "effect/Effect"
 * import { sendDailyNotice } from "@/notice/Notice"
 *
 * console.log(Effect.isEffect(sendDailyNotice(DateTime.zoneMakeNamedUnsafe("America/Chicago")))) // true
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const sendDailyNotice = Effect.fn("ReviewNotice.send")(function* (timeZone: DateTime.TimeZone) {
  const now1 = yield* DateTime.now;
  const today = docketDayInZone(now1, timeZone);
  const list2 = yield* (yield* ReviewItemStore).list;
  const questions = A.filter(list2, ReviewItem.guards.question);
  const digest = yield* (yield* QuestionQueue).digest(DigestSelection.make({ today, items: questions }));
  return yield* (yield* DailyNotice).sendIfDue({ digest, today });
});

const encodeOutcomeLine = S.encodeEffect(S.fromJsonString(DailyNoticeOutcome));

/**
 * Send today's notice if one is due, and return its outcome as the one JSON
 * line `notice` prints to the journal.
 *
 * **Details**
 *
 * The line is the encoded `DailyNoticeOutcome`: a status, the day, and for a
 * sent notice the count it said. It never carries a question, the Claude Code
 * folder or the link, which go only into the email. `notice` prints exactly
 * this line and nothing else.
 *
 * **Example** (Reference the outcome line)
 *
 * ```ts
 * import * as DateTime from "effect/DateTime"
 * import * as Effect from "effect/Effect"
 * import { noticeOutcomeLine } from "@/notice/Notice"
 *
 * console.log(Effect.isEffect(noticeOutcomeLine(DateTime.zoneMakeNamedUnsafe("America/Chicago")))) // true
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const noticeOutcomeLine = flow(sendDailyNotice, Effect.flatMap(encodeOutcomeLine));

/**
 * The services `sendDailyNotice` needs besides the hub's stores, over a notice
 * mailbox that sends from `mailbox` to itself.
 *
 * **Details**
 *
 * Each notice day is claimed by creating `notice-sent/<YYYY-MM-DD>` in
 * `dataDirectory` before the notice is sent, so two runs on the same day send
 * at most one notice. With a `claudeFolder`, the
 * email adds an "Answer them in Claude Code" link that opens Claude Code there
 * with "Walk me through my waiting review questions." typed in; the notice's
 * outcome stays count-only either way. The caller provides the `M365`
 * connection and the stores the questions and their answers are read from.
 *
 * **Example** (Make the notice layer)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as O from "effect/Option"
 * import { makeNoticeLayer } from "@/notice/Notice"
 *
 * const layer = makeNoticeLayer({
 *   claudeFolder: O.none(),
 *   dataDirectory: "/var/lib/practice-review-hub",
 *   mailbox: "attorney@example.test"
 * })
 * console.log(Layer.isLayer(layer)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const makeNoticeLayer = (options: {
  readonly claudeFolder: O.Option<NoticeClaudeFolder>;
  readonly dataDirectory: string;
  readonly mailbox: M365MailAddress;
}): Layer.Layer<DailyNotice | QuestionQueue, never, AnswerLog | FileSystem.FileSystem | M365 | Path.Path> =>
  Layer.merge(
    DailyNoticeLive.pipe(
      Layer.provide(
        makeNoticeMailboxLayer(
          NoticeMailboxConfig.make({
            claudeLink: O.map(options.claudeFolder, (folder) =>
              NoticeClaudeLink.make({ folder, prompt: REVIEW_QUESTIONS_PROMPT })
            ),
            dataDirectory: options.dataDirectory,
            mailbox: options.mailbox,
          })
        )
      )
    ),
    QuestionQueueLive
  );

/**
 * Read the notice's mailbox settings and return `send`, the program that
 * sends one notice and gives its outcome line.
 *
 * **Details**
 *
 * The settings are read once, here, so a missing one fails before the first
 * notice. The mailbox connection is opened anew for each notice.
 *
 * **Example** (Reference the preparation)
 *
 * ```ts
 * import { prepareNotice } from "@/notice/Notice"
 *
 * console.log(prepareNotice.length) // 1
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const prepareNotice = Effect.fn("ReviewNotice.prepare")(function* <E, R>(options: {
  readonly config: ReviewNoticeConfig;
  readonly mailbox: (appOnly: M365AppOnlyConfigInput) => Layer.Layer<M365, E, R>;
}) {
  const connection = yield* loadM365AppOnlyEnv(NOTICE_ENV_PREFIX);
  const mailbox = yield* S.decodeEffect(M365MailAddress)(connection.mailbox);
  const layer = makeNoticeLayer({
    claudeFolder: options.config.claudeFolder,
    dataDirectory: options.config.dataDirectory,
    mailbox,
  }).pipe(Layer.provide(options.mailbox(M365AppOnlyConfigInput.make(connection.appOnly))));
  return { send: runWith(noticeOutcomeLine(options.config.timeZone), layer) };
});
