# Platform administration and support — 2.1.11

## Production bootstrap and migration

A new installation has one active creator account (the owner name/login configured for this project), no demo students, teachers, managers, classrooms, schools or sample content. Passwords are never prefilled or displayed as quick-login cards. Static bootstrap stores only a salted verifier; server bootstrap uses bcrypt. Real creator credentials are not repeated in test fixtures or public UI. Tests install independent explicit fixtures and passwords.

Existing static data upgrades once: exact known demo accounts are disabled/renamed, demo rooms and untouched demo schools are removed, while user-created records (allocated from ID 101 in the old store) remain. Old creator/unsigned local sessions are invalidated. Disabled manager records that still own real content can be restored through an explicit school credential reset. Upgrade/read failures do not silently replace the database with a fresh seed. Back up existing data before any production upgrade.

The SQLite migration retires known default-password demo accounts without deleting real users or their ownership references; exact demo-room slugs owned by those retired demo accounts are removed. New server instances no longer create sample records. Set `NOVARA_CREATOR_PASSWORD` to provision a different initial server password **before first initialization/migration**; it is not reapplied on every restart. No endpoint can create a second creator.

## Explicit admin capabilities

Only the creator can list/create/update/disable program admins at `/api/platform/admins`. Admins start with no capabilities, and changes are evaluated by the backend rather than trusting APK edition or UI visibility:

- `schools_manage`: school administration and limits (static school workflow).
- `rooms_manage`: room creation/management.
- `monitor`: aggregate school/classroom monitoring.
- `classroom_enter`: authorized program-admin classroom entry.
- `support_view`: read and answer all support tickets. Other signed-in users see only their own tickets.
- `support_access`: delegated corrections of the account associated with a ticket. Also requires `support_view` at session creation.
- `billing_manage`: subscriptions and organization settings.

Admins cannot provision admins/creators or use ordinary `/api/users` or registration as a provisioning bypass. Teacher accounts are not automatically classroom moderators in arbitrary classrooms. Only the teacher assigned by room credentials, a legitimate owner/member, or an authorized program admin gets moderator privileges. A school-manager account cannot inherit host privileges from school room ownership.

## Full-capacity classroom entry

Creator and authorized program admins enter with host-equivalent classroom controls and the visible designation **ادمین برنامه**. They do not consume student seats and can join even when student/org capacity is full. An admin without `classroom_enter` is rejected. A school manager is a normal participant for capacity purposes, not a program admin. The server checks actual live participants; an unrelated operator account cannot promote itself through room membership endpoints. Revoked admin permissions are checked on reconnect and subsequent socket actions.

## Support storage and privacy

A small, labeled support button appears across web and all APK editions. The form asks for full name and message. The server records the authenticated `user_id` from the session, never a client-selected account ID. Unauthenticated visitors get an unguessable ticket receipt; they cannot pretend to be another account and there is no account impersonation for a guest ticket. Receipt hashes are stored in SQLite, receipts travel in `X-Support-Receipt`, and authorized staff responses are retrieved with the same ticket thread.

Ticket creation commits the ticket and first message in one SQLite transaction **before** returning success. The widget does not invent a staff response or show a local save as a successful server submission. In static/no-server mode the widget explicitly disables sending. The static support adapter remains available for isolated regression fixtures, not as shared server storage.

A support agent can reply with `support_view` alone. Account access requires both grants and is scoped to the ticket's actual, active non-admin/non-creator account. The delegated session expires after 15 minutes and permits only profile-name/phone/bio correction; it cannot change roles, privileges, passwords or billing. Entry and correction attempts are audited with actor and target IDs. A visible banner allows returning to the original account and revokes the delegated session. Revoking the actor's grant invalidates delegated sessions on the next request. This is deliberately **not** invisible, unrestricted impersonation or access to creator/admin accounts.

Server sessions use signed JWTs and fresh DB permissions. Without an explicit `JWT_SECRET`, a random persistent signing key is created in the private data directory (0600); back up the directory and do not publish it. Static local user sessions now use opaque random tokens, but local storage is still controlled by the device owner and is not a server-authoritative security boundary.

## Deployment boundary — not yet hosted

No server/domain has been deployed or configured for the user's APKs in this change. Shared support delivery, cross-device admin accounts, and global monitoring require a reachable HTTPS Node.js backend with a persistent private data volume. Local/static mode cannot deliver one device's tickets to another. Monitoring explicitly distinguishes unavailable local counts from zero students.

The Express backend now implements persistent school/manager creation, school edits and manager password resets, scoped user provisioning, package metadata, class allocation/edit/delete, private support and grouped monitoring. Classrooms use the same server `rooms` records as Socket.IO and teacher-login; school seats are transactionally allocated across active rooms. Generic room mutation endpoints reject school rooms so quotas cannot be bypassed. School deletion archives its rooms without destroying attendance/history. Managers cannot create schools, edit school quotas or purchase/renew subscriptions.

The new UI shares only stable school/class identifiers (`slug`), not domain-specific links. A real production browser test verifies three independent contexts can discover the shared records by identifier without copying local storage. This requires a common server. Legacy static encrypted invite parsing is retained for compatibility, but static snapshots are **not automatically imported into the trusted server database**. Existing real local data needs a reviewed migration before switching modes.

See [Windows Server 2022 installation](windows-server-install-fa.md) for the native Windows/ESXi package, HTTPS, LocalService boot task, data backup, TURN prerequisites and acceptance checklist. No customer's server/domain or Android device has been remotely configured/tested. APKs need the actual HTTPS origin at build time (`VITE_SERVER_URL` / workflow `server_url`); the pinned host takes precedence over query-string overrides. A domain move preserves identifiers when the database is preserved. New-domain APK routing still needs a rebuild or keeping the original domain.

## Verification

```sh
npm run typecheck
node --import tsx --test scripts/class-creation.test.ts scripts/school-flow.test.ts scripts/platform-permissions.test.ts scripts/server-platform.test.ts scripts/server-migration.test.ts scripts/server-schools.test.ts
npm run build:android:web
npm run test:browser
npm run build
npm run test:server-browser
npm run build:pages
```

`server-platform.test.ts` launches the actual Express/Socket.IO application against isolated temporary SQLite storage. It checks persistence, ticket privacy, grants and revocation, delegated profile correction, and real socket admission with a full classroom (creator/authorized admin admitted; school manager/unassigned teacher denied). Browser profiles test keyboard/focus retention, hidden demo credentials, admin checkbox persistence, and visible/audited support-session return using explicit fixtures. They are not physical Android or live-media/network field tests.

## Public-IP delivery

A purchased domain is optional. See [public-IP HTTPS](public-ip-install-fa.md) for the explicit ACME shortlived issuer, continuous renewal requirements and NAT/hairpin routing. Per-installation public/private IPs are generated only into ignored handoff ZIPs. A pinned-backend browser test intercepts all external requests and verifies routing, not live deployment/TLS. The APK bundle manifest records its build-time server origin, which CI verifies in all four APKs. No certificate-error bypass or private-IP/HTTP fallback is added.
