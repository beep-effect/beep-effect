# Practice contacts: grant and removal

All identifiers and mailbox values below are placeholders. The orchestrator runs
the administrative commands. A worker never runs tenant-administration commands.

## 1. Grant (route A)

Reuse the existing certificate registration `beep-agent-outbox` and its Exchange
service principal. Add no registration or Entra permission; its
`requiredResourceAccess` remains empty. Entra and Exchange grants are additive.
Use the new attorney-only scope rather than the existing shared scope.

Connect the administrative Exchange Online PowerShell session, or obtain the
Exchange token in the orchestrator's already authenticated az session. Each
operation below has equivalent PowerShell and Exchange admin REST forms.

```powershell
Connect-ExchangeOnline
```

```sh
T=$(az account get-access-token --resource https://outlook.office365.com --query accessToken -o tsv)
```

Create the scope, assign the contacts role, then test the attorney and comparison
mailbox. Only the contacts row must be `InScope=True` for the attorney and
`InScope=False` for the other mailbox. Pre-existing mail/calendar grants may
still report True on the other mailbox: record that without changing them.

```powershell
New-ManagementScope -Name "beep-practice-contacts-mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq '<attorney-mailbox>'"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"New-ManagementScope","Parameters":{"Name":"beep-practice-contacts-mailbox","RecipientRestrictionFilter":"PrimarySmtpAddress -eq '<attorney-mailbox>'"}}}
JSON
```

```powershell
New-ManagementRoleAssignment -Name "beep-practice-contacts-readwrite" -App "<outbox-enterprise-app-object-id>" -Role "Application Contacts.ReadWrite" -CustomResourceScope "beep-practice-contacts-mailbox"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"New-ManagementRoleAssignment","Parameters":{"Name":"beep-practice-contacts-readwrite","App":"<outbox-enterprise-app-object-id>","Role":"Application Contacts.ReadWrite","CustomResourceScope":"beep-practice-contacts-mailbox"}}}
JSON
```

```powershell
Test-ServicePrincipalAuthorization -Identity "<outbox-enterprise-app-object-id>" -Resource "<attorney-mailbox>"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Test-ServicePrincipalAuthorization","Parameters":{"Identity":"<outbox-enterprise-app-object-id>","Resource":"<attorney-mailbox>"}}}
JSON
```

```powershell
Test-ServicePrincipalAuthorization -Identity "<outbox-enterprise-app-object-id>" -Resource "<other-mailbox>"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Test-ServicePrincipalAuthorization","Parameters":{"Identity":"<outbox-enterprise-app-object-id>","Resource":"<other-mailbox>"}}}
JSON
```

Hand back values only: `contacts-inscope attorney=True other=False` with UTC time.
No ids or addresses enter the evidence. Authorization propagation may take
30 minutes to two hours.

The grant uses the existing outbox registration. A dedicated registration,
if needed later, follows the outbox runbook's steps 1–5 and stores new fields
through the workstation's PATH `op` shim.

## 2. Remove the grant

The orchestrator removes the contacts assignment before removing its scope.
Exchange refuses scope deletion while an assignment still references it.
The outbox's three previous assignments and `beep-docket-intake-mailbox` stay
untouched. Obtain `$T` as in §1 for the equivalent REST forms.

```powershell
Remove-ManagementRoleAssignment -Identity "beep-practice-contacts-readwrite" -Confirm:$false
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Remove-ManagementRoleAssignment","Parameters":{"Identity":"beep-practice-contacts-readwrite"}}}
JSON
```

```powershell
Remove-ManagementScope -Identity "beep-practice-contacts-mailbox" -Confirm:$false
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Remove-ManagementScope","Parameters":{"Identity":"beep-practice-contacts-mailbox"}}}
JSON
```

Verify no contacts role assignment for the outbox app, and no contacts authorization row:

```powershell
Get-ManagementRoleAssignment -Role "Application Contacts.ReadWrite"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Get-ManagementRoleAssignment","Parameters":{"Role":"Application Contacts.ReadWrite"}}}
JSON
```

```powershell
Test-ServicePrincipalAuthorization -Identity "<outbox-enterprise-app-object-id>" -Resource "<attorney-mailbox>"
```

```sh
curl --fail-with-body -sS -X POST "https://outlook.office365.com/adminapi/beta/<tenant-id>/InvokeCommand" \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -H "X-ResponseFormat: json" -H "X-AnchorMailbox: UPN:<admin-upn>" \
  --data-binary @- <<'JSON'
{"CmdletInput":{"CmdletName":"Test-ServicePrincipalAuthorization","Parameters":{"Identity":"<outbox-enterprise-app-object-id>","Resource":"<attorney-mailbox>"}}}
JSON
```

Route A added no Entra grant, so Graph requires no removal. Confirm the service
principal has no Graph `Contacts.ReadWrite` application role assignment:

```sh
az rest --method GET --url "https://graph.microsoft.com/v1.0/servicePrincipals/<outbox-enterprise-app-object-id>/appRoleAssignments"
```

Primary API references: [Application RBAC](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac),
[child folders](https://learn.microsoft.com/en-us/graph/api/contactfolder-list-childfolders?view=graph-rest-1.0),
and [contact deletion](https://learn.microsoft.com/en-us/graph/api/contact-delete?view=graph-rest-1.0).
