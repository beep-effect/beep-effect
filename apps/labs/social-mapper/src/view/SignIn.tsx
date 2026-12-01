import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { useAtom, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { platforms, signIn } from "@/client/Session.atoms";
import { Trouble } from "./Trouble.tsx";
import type { Installed } from "@/core/catalog";

function SignIn({ installed }: { readonly installed: Installed }) {
  const [state, open] = useAtom(signIn(installed.platform));
  return (
    <div className="flex items-center gap-2">
      <Badge variant="outline">{installed.platform}</Badge>
      {state.waiting ? (
        <Button size="sm" variant="secondary" onClick={() => open(Atom.Interrupt)}>
          Finish sign-in
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => open(installed.entry)}>
          Sign in
        </Button>
      )}
      <Trouble result={state} />
    </div>
  );
}

/**
 * A sign-in badge for every platform the lab maps, or why there are none yet.
 *
 * **Example** (Place the sign-in badges)
 *
 * ```ts import.meta.vitest name="Place the sign-in badges"
 * import { SignIns } from "@/view/SignIn"
 * import { createElement } from "react"
 *
 * createElement(SignIns).type === SignIns // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function SignIns() {
  const installed = useAtomValue(platforms);
  return (
    <div className="flex flex-wrap items-center gap-4">
      {A.map(AsyncResult.getOrElse(installed, A.empty<Installed>), (entry) => (
        <SignIn key={entry.platform} installed={entry} />
      ))}
      <Trouble result={installed} />
    </div>
  );
}
