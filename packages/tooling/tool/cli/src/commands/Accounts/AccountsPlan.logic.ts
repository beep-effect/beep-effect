/**
 * Subscription plans: the name to show for the text a provider or T3 Code
 * reports, and how large the plan's weekly quota is.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $RepoCliId.create("commands/Accounts/AccountsPlan.logic");

/**
 * A subscription plan as the accounts board names it.
 *
 * **Details**
 *
 * `weeklySize` is the plan's weekly quota as a multiple of the provider's entry
 * paid plan (Claude Pro, ChatGPT Plus). It is none for a plan the table does
 * not know, and sizes of two providers are not comparable.
 *
 * **Example** (Make a plan of unknown size)
 *
 * ```ts
 * import { AccountPlan } from "@beep/repo-cli/test/Accounts"
 * import * as O from "effect/Option"
 *
 * console.log(AccountPlan.make({ name: "Team", weeklySize: O.none() }).name) // "Team"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountPlan extends S.Opaque<AccountPlan, { readonly brand: unique symbol }>()(
  S.Struct({ name: S.String, weeklySize: S.Option(S.Finite) }).pipe(
    $I.annoteSchema("AccountPlan", {
      description:
        "A subscription plan's display name and its weekly quota relative to the provider's entry paid plan.",
    })
  )
) {}

const known = (name: string, weeklySize: number) => AccountPlan.make({ name, weeklySize: O.some(weeklySize) });

// decision: accounts-rank-by-plan-size
const knownPlans = HashMap.fromIterable<string, AccountPlan>([
  ["claude/pro", known("Pro", 1)],
  ["claude/max", known("Max", 5)],
  ["claude/ultra", known("Ultra", 10)],
  ["codex/free", known("Free", 0.1)],
  ["codex/go", known("Go", 0.4)],
  ["codex/plus", known("Plus", 1)],
  ["codex/prolite", known("Pro 100", 10)],
  ["codex/pro 100", known("Pro 100", 10)],
  ["codex/pro", known("Pro 200", 20)],
  ["codex/pro 200", known("Pro 200", 20)],
  ["codex/promax", known("Pro 500", 50)],
  ["codex/pro 500", known("Pro 500", 50)],
]);

const withoutProductWords = (plan: string): string =>
  pipe(plan, Str.replace(/^(claude|chatgpt)\s+/i, ""), Str.replace(/\s+subscription$/i, ""), Str.trim);

/**
 * Read the plan text a provider or T3 Code reports.
 *
 * **Details**
 *
 * The same plan arrives under several spellings: the Codex API says `promax`
 * where T3 Code says `ChatGPT Pro 500 Subscription`. Both give the plan `Pro 500`.
 * A plan the table does not know keeps its own text, without the product name and
 * the word "Subscription".
 *
 * **Example** (Two spellings of one plan)
 *
 * ```ts
 * import { accountPlan } from "@beep/repo-cli/test/Accounts"
 *
 * console.log(accountPlan("codex", "promax").name) // "Pro 500"
 * console.log(accountPlan("codex", "ChatGPT Pro 500 Subscription").name) // "Pro 500"
 * ```
 *
 * @param provider - The account's provider, such as `claude` or `codex`.
 * @param plan - The plan text as reported.
 * @returns The plan's display name and weekly size.
 * @category utilities
 * @since 0.0.0
 */
export const accountPlan: {
  (plan: string): (provider: string) => AccountPlan;
  (provider: string, plan: string): AccountPlan;
} = dual(2, (provider: string, plan: string): AccountPlan => {
  const name = withoutProductWords(plan);
  return O.getOrElse(HashMap.get(knownPlans, `${provider}/${Str.toLowerCase(name)}`), () =>
    AccountPlan.make({ name, weeklySize: O.none() })
  );
});
