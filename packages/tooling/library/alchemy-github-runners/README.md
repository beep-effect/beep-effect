# @beep/alchemy-github-runners

Ephemeral self-hosted GitHub Actions runners on EC2 Spot, declared with Alchemy and run by
Effect Lambdas. The Lambdas are a port of the `lambdas/functions/*` handlers of
[`github-aws-runners/terraform-aws-github-runner`](https://github.com/github-aws-runners/terraform-aws-github-runner)
v7.10.1, the version the retired Pulumi fleet pinned.

## Status

The package carries the schemas, service contracts, live layers, Lambda programs (entry points under
`src/internal/lambda/`), the runner user data, `RunnerSweep` and the `RunnerFleet` composite. Each pool launches from a
`RunnerLaunchTemplate` (`@beep/alchemy-aws-extras`) that the composite declares; the caller supplies the AMI,
network, disk and tag inputs.

## Attribution

The scale-up, scale-down, webhook dispatch, job retry, SSM housekeeper, termination watcher and
runner-binaries syncer logic is ported from `github-aws-runners/terraform-aws-github-runner`,
released under the MIT License:

```text
MIT License

Copyright (c) 2025 GitHub Terraform AWS runners
Copyright (c) 2020-2024 Koninklijke Philips N.V., https://www.philips.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Every source file that carries ported logic repeats a short notice pointing here.

## Design

Design order is schema, then service contract, then implementation. This section is the design;
the code follows it.

### Schemas

| Module | Shapes |
| --- | --- |
| `WorkflowJob.models` | The subset of GitHub's `workflow_job` webhook payload the dispatcher reads (action, job id, labels, repository, owner type, installation), the inbound webhook request (lower-cased headers plus raw body) and the response (status and body). |
| `RunnerMessages.models` | Queue messages: `ActionRequestMessage` (webhook to build queue, upstream's wire shape kept so a message survives a mixed fleet), its retry form with `retryCounter`, and `DeregisterRetryMessage` (termination watcher to its retry queue). |
| `RunnerPool.models` | Fleet and pool configuration: instance types, capacity type, allocation strategy, on-demand failover error codes, VM cap, labels and label-match mode, runner group, name prefix, minimum running time, boot time, idle count, job-retry policy, runner OS and architecture. |
| `RunnerRuntime.models` | What each Lambda decodes from its environment at cold start: webhook matchers (queue URL plus labels per pool), pool runtime config (scale-up, job retry, scale-down), housekeeper paths, termination-watcher filters, syncer target. One JSON env var per Lambda, decoded once. |
| `RunnerInstance.models` | The `ghr:*` EC2 tag vocabulary and the runner inventory row decoded from `DescribeInstances`. |
| `Ec2Events.models` | EventBridge events: `EC2 Spot Instance Interruption Warning` and `EC2 Instance State-change Notification`. |
| `SsmParameters.models` | SSM path layout: per-pool token path (one-use JIT configs keyed by instance id), the runner-group id cache, the App id, key and webhook-secret parameter names. |
| `GitHubRunners.models` | GitHub-side rows: self-hosted runner (id, name, status, busy), runner group, job status, installation token. |

### Services

| Service | Operations | Live layer |
| --- | --- | --- |
| `GitHubAppAuth` | App JWT, installation lookup for an org or repo, installation access token | distilled GitHub `App.appJwt` and `apps.*` |
| `GitHubRunners` | job status, runner group by name, JIT config, registration token, get, list and delete a self-hosted runner (org or repo scope) | distilled GitHub `actions.*` |
| `Ec2Fleet` | `CreateFleet` (instant), list runners by tag filter, terminate, tag, untag, describe by id | distilled `ec2` |
| `SsmStore` | get (decrypted), put SecureString with tags, delete, list by path | distilled `ssm` |
| `MessageQueue` | send with optional delay | distilled `sqs` |
| `RunnerBinaries` | latest `actions/runner` release asset, cached object version tag, upload | distilled GitHub `repos.getLatestRelease`, `fetch`, distilled `s3` |

Every Lambda program depends only on these contracts, so the tests run each program against
in-memory fakes with no AWS or GitHub credentials.

### Event flow

```text
GitHub workflow_job (queued)
  -> webhook Lambda (function URL): HMAC-SHA256 check, repository allow list,
     label match per pool (exact or bidirectional), SendMessage to the pool's build queue
  -> build queue (SQS; a waiting message lives one day) -> scale-up Lambda (reserved concurrency 1, partial batch failures):
     group by owner, optional "still queued" check, count live runners against the VM cap,
     CreateFleet instant (Spot, capacity-optimized, instance types x subnets; on-demand failover
     on the configured error codes), JIT config per instance into SSM (tagged InstanceId),
     tag ghr:github_runner_id; messages over the cap go back as batch failures
     and the rest are published to the job-retry queue
  -> job-retry queue (delayed) -> job-retry Lambda: job still queued -> back to the build queue
  -> instance boots: user data reads its JIT config from SSM, deletes it, runs one job, powers off
scale-down Lambda (every minute): orphan sweep, idle and minimum-running-time checks,
  deregister then terminate; boot-timeout instances are tagged ghr:orphan
termination watcher (EventBridge: Spot interruption warning, state change to
  shutting-down/terminated): deregister the runner; a busy runner goes to the
  deregister-retry queue
SSM housekeeper (daily): delete token parameters older than N days
runner-binaries syncer (daily): mirror the latest actions/runner tarball into S3
```

The `record failed; SQS will redeliver it` warning identifies the failed record
by its `messageId` annotation. AWS and GitHub API failures on these records,
job-retry publish failures and build DLQ send failures include `service`,
`operation`, `code`, `status` and `retryable`. The retry flag describes the
provider failure. It does not decide which SQS records are redelivered.

The `runner binaries` log records `uploaded` as
`true` after an upload and `false` when the cached name matches the release.

The housekeeper logs the number of stale parameters found (`staleCount`) and
whether the run was a dry run (`dryRun`). The count includes failed deletions.
Each failed deletion emits a warning with the service, operation, error code, status and
retryability. Cleanup continues without logging parameter names or provider text.

Each scale-down pass logs `decisionCount` and `actionCounts` for the decisions
made in that pass. Only `terminated` decisions contribute IDs to
`terminatedInstanceIds`. A pass with no decisions logs zero, an empty action
map and an empty ID list.

Scale-down warnings identify the affected instance or the number of instances
in a group whose GitHub registry could not be read. They omit owner names,
runner names and provider messages. A sign-in failure without a provider
response has unknown retryability (`null`). An `orphaned` decision records
the tagging attempt. Check for a `createTags` warning if the tag is absent.

### Capacity and retries

If the optional job status check fails, scale-up warns with the job and message
IDs and still treats the job as queued. Status logs omit repository names.
A missing runner group cache entry triggers a GitHub lookup. Failed reads and
invalid cached IDs also trigger that lookup and emit a warning without the
parameter path, cached value or provider message.
A failed cache write warns and leaves the resolved group ID usable. If a
delivery installation token fails, the runner logs safe error fields before
looking up the installation again.

Scale-up reads the pool's token path in Parameter Store before listing EC2
instances. It counts each visible runner once by instance ID, then adds unconsumed tokens
at most 15 minutes old for instances missing from that list. A failed read
returns the group's messages for retry without launching anything. If EC2
visibility lags behind boot and token consumption, the count can still fall
short. The pool cap alone cannot guarantee a hard limit across invocations.

The build queue retains jobs for one day. Its one-minute visibility timeout
matches the scale-up function timeout. Each redelivery increases the receive
count even for jobs waiting at the cap, so automatic redrive is disabled.
Deterministic configuration failures go directly to the dead-letter queue.
Scale-up acknowledges malformed build messages and logs only their IDs.
If the SQS envelope itself fails to decode, the batch fallback requests
redelivery for each nonempty string message ID it can recover, even when
a record lacks a body. Records without a usable ID cannot be named.
A failed configuration must release
its token or the failed runner can occupy a slot for the rest of the window.

After a lost response, a conflict can confirm a successful create only for
the instance-specific JIT configuration or token. GitHub rate limits can
arrive as HTTP 403 and AWS throttling as HTTP 400. Check the provider error
before interpreting the status. Scale-up failure logs retain operation IDs,
failure classes, codes and statuses. They omit provider messages, repository
names and token parameter paths. Returned configuration failures still carry
a bounded diagnostic with known secrets and long tokens masked.

### Fleet permissions and memory

Keep the configured permissions boundary on every fleet role. Runner token
decryption is restricted to Parameter Store in the stage account and region
and to the pool's token path through the KMS encryption context. The mirror
needs `s3:AbortMultipartUpload` in addition to `s3:PutObject` to clean up
parts after failed uploads.

A missing `name` tag is a quiet cache miss. If the tag read fails, the syncer
warns unless S3 returns `NoSuchKey`. The role lacks `s3:ListBucket`, so the first
sync of a new fleet may log `runner mirror: cached tag read failed` once
with `AccessDeniedException` before the first upload. The syncer still
downloads the archive. If the warning recurs after a successful sync,
check the role’s `s3:GetObjectTagging` access to the mirrored object.

If aborting a failed multipart upload also fails, the mirror warns and
returns the original failure. Check for incomplete uploads after an abort
warning. Neither warning includes the bucket, object key, upload ID or
provider message.

The SSM housekeeper and termination watcher each use 256 MB. With the
128 MB default, their observed peaks were 120 MB and 126 MB respectively
on 2026-11-20. Housekeeper work grows with the token count.

### Runner shutdown

The bootstrap script installs its exit handler before running post-install
commands. It collects their EXIT traps and ignores nonzero return codes
when running them during cleanup. The handler requests EC2 termination on
every exit for ephemeral runners and only on failure for persistent runners.
During fleet deletion, the sweep retries a busy runner's deregistration
(HTTP 422) up to eight times at 15-second intervals. The resources the sweep
reads must remain available until it completes.

### Composite resource graph

`RunnerFleet` declares one fleet under `Namespace.push(...)`, all shipped Alchemy primitives
except the launch template (an input until `@beep/alchemy-aws-extras` lands) and `RunnerSweep`:

```text
Fleet
  KMS.Key + KMS.Alias                       App secrets and token parameters
  SSM.Parameter x3 (SecureString)           App id, App key (base64), webhook secret: caller values
  S3.Bucket                                 runner binaries
  Lambda.Function webhook (function URL)    + inline policy: SQS send to every pool queue, SSM read
  Lambda.Function syncer + EventBridge.Rule + Lambda.Permission
  Lambda.Function housekeeper + EventBridge.Rule + Lambda.Permission
  Lambda.Function termination-watcher + EventBridge.Rule x2 + Lambda.Permission x2
    + SQS.Queue deregister-retry (+ DLQ) + Lambda.EventSourceMapping
    + kms:Decrypt with kms:EncryptionContext:PARAMETER_ARN (no KMS grant)
  IAM.Role runner + IAM.InstanceProfile    per pool
  Pool <name> (one per pool)
    SQS.Queue build + DLQ (no redrive), SQS.Queue job-retry + DLQ
    Lambda.Function scale-up (reserved concurrency 1) + EventSourceMapping
    Lambda.Function job-retry + EventSourceMapping
    Lambda.Function scale-down + EventBridge.Rule + Lambda.Permission
  RunnerSweep                               delete-only: terminates and deregisters what scale-up made
```

There is no autoscaling group: Spot capacity is a runtime `CreateFleet` call.

Names: without `namePrefix` every resource takes Alchemy's generated name, which derives from the
stack state. With `namePrefix` (lower case, at most 28 characters) the composite pins every name it
chooses (functions and so their log groups, queues, runner roles, instance profiles, launch templates,
rules, the bucket as `<prefix>-binaries-<account id>`; `RunnerFleetNames.ts`), so a lost or moved
state cannot mint a second fleet. Lambda execution roles stay generated: `Lambda.Function` takes no
role name.

## Out of scope here

The org runner group and the GitHub App webhook URL stay outside IaC. Nothing in this package reads 1Password or
mints an App; the caller supplies the secret values.
