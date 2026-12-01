import { useAtomValue } from "@effect/atom-react";
import * as O from "effect/Option";
import { shown } from "@/client/Parties.atoms";
import { AddParty } from "@/view/AddParty";
import { PartyDetail } from "@/view/PartyDetail";
import { PartyList } from "@/view/PartyList";
import { SignIns } from "@/view/SignIn";

/**
 * The lab's window: the sign-in badges, the parties, and the open party.
 *
 * **Example** (Place the window)
 *
 * ```ts import.meta.vitest name="Place the window"
 * import { App } from "@/App"
 * import { createElement } from "react"
 *
 * createElement(App).type === App // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function App() {
  const open = useAtomValue(shown);
  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-semibold text-2xl">Social mapper</h1>
        <SignIns />
      </header>
      <div className="grid gap-6 md:grid-cols-4">
        <aside className="md:sticky md:top-0 md:-mt-4 md:max-h-screen md:self-start md:overflow-y-auto md:py-4">
          <PartyList />
        </aside>
        <section className="md:col-span-3">
          {O.match(open, {
            onNone: () => <p className="text-muted-foreground">Choose a party, or add one.</p>,
            onSome: (party) => <PartyDetail key={party} party={party} />,
          })}
        </section>
      </div>
      <AddParty />
    </main>
  );
}
