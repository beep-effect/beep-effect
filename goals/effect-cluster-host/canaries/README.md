# Initial routing canary

Run `bun test goals/effect-cluster-host/canaries/runner-background.test.ts` after a frozen install.
The six cases execute the routing closure extracted from each installed package entry (Bun's
TypeScript and Node's compiled JavaScript), using the real Effect runtime and a namespace probe
that reads a fixture Sharding service. They check fallback, preservation of a handler's service, waiting and cancellation.
Set `BEEP_CLUSTER_CANARY_ROOT` to an unpatched beta.88 package directory for the
negative control: background calls fail and pre-join calls do not wait. These scoped cases
exercise the installed closure, not bootstrap, HTTP, Postgres or a real cluster. The conformance
package and swarm proof remain required; this directory is an interim executable checkpoint.
