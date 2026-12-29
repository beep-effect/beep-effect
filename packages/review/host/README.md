# @beep/review-host

The Review host checks one reconciled verdict fact against a frozen import
plan before sending it to Alchemy. It has no live writer or network endpoint.

[prepareVerdictSegments](src/VerdictPlan.host.ts) takes source metadata and
frozen bytes. It checks the digest, UTF-8, line boundaries and blank lines,
then reconciles the whole history and computes individual segment digests.
The host decodes each legacy row directly and checks it again before import.
Use `encodeLegacyVerdict` to translate committed events for the rollback writer.

Persist the plan before importing. Use a fresh destination per frozen source,
one writer, and one import ID per global ordinal. Reserve the `review-import:`
prefix for historical facts. The caller must verify the entire source identity,
size and digest independently and supply the observed metadata, decoded event
and exact bytes from the half-open segment range.

[importVerdictSegment](src/VerdictImport.host.ts) checks the observed plan,
byte count and SHA-256 digest. On an accepted import or retry it checks the
returned stream, version and event. Stop on any mismatch. A receipt mismatch
can mean the destination already contains a different fact under the same ID.
Reconcile it before advancing the checkpoint.

The [synthetic tests](test/VerdictImport.test.ts) use the in-memory Review
model. Durable storage, source freezing and writer fencing remain separate
host responsibilities.
