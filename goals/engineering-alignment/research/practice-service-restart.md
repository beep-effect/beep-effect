# Review hub restart through the deployment entry point

On Linux with Bun 1.5.0 at `d2168ad9a36`, the [service unit](../../../apps/practice-service/deploy/practice-service.service)
entry point preserved a synthetic batch lock across two processes. The
probe used the real HTTP server and file writer. It did not load a live
environment, run the unit manager or contact a mailbox.

## Repeat the probe

1. Create a private temporary folder. Use it for both HOME and
   `PRACTICE_REVIEW_HUB_DATA_DIR`. Start with an empty environment, adding
   PATH, those two paths, an unused loopback PORT, a fresh random UUID for
   `PRACTICE_REVIEW_HUB_API_TOKEN` and `attorney@example.test` for
   `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS`. Set `PRACTICE_SERVICE_REVIEW_HUB`
   to true and both `PRACTICE_SERVICE_DOCKET_INTAKE` and
   `PRACTICE_SERVICE_NOTICE` to false.
2. Write one LF-terminated line to `verdicts.jsonl` and create
   `verdicts.jsonl.lock` exclusively with the text `synthetic handover`.

   ```json
   {"itemId":"kg-answer:1","batchId":"A","verdict":"right","revision":7,"recordedAt":200}
   ```

3. From the repository root run
   `bun --no-env-file run apps/practice-service/src/bin.ts serve`.
   On each launch, POST to the loopback MCP endpoint with the correct
   bearer token but a different `tailscale-user-login`, then with the
   allowed login and a wrong token. Both returned HTTP 403 on each launch.
4. Connect with the two correct headers using the HTTP client from
   `@beep/mcp-kit/client`. Call `review_record_verdict` for the same item
   and batch with verdict `withdrawn`. The tool returned `store-unavailable`
   and preserved both files byte for byte.
5. Remove only the synthetic claim, retry the same call and invoke
   `review_lock_batch` for A. Both succeeded. Send SIGTERM and await exit.
   The original line remained the exact prefix. The only additions were
   the withdrawal at revision 8 and a locked row at revision 9.
6. Start a fresh process on another port with the same directory. Repeat
   the access checks and authenticated withdrawal. The tool returned
   `locked`. After shutdown the file matched the first shutdown byte for
   byte and no claim remained. Remove the temporary folder.

Repeat with a fresh directory and send SIGKILL instead of SIGTERM after
the batch lock succeeds in step 5. The child reported SIGKILL. The same
access checks, revision sequence, lock refusal and byte comparison passed.
This covers process loss after acknowledgement. SQLite cutover,
power loss and the installed service manager remain separate checks.
