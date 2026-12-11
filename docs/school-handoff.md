# School and classroom identifiers — 2.1.10

## Production server flow

1. Creator or admin with `schools_manage` creates a school with explicitly entered total room/seat allocations and dedicated manager credentials.
2. Share the **school identifier**, e.g. `school-north`, not a URL. Manager enters it in `/manager-gate` along with their own login/password.
3. Manager can see only their own schools and classes. They create a class by directly assigning dedicated teacher username/password and participant capacity. There is no teacher selector in the school-class form.
4. Each class is a real SQLite `rooms` row linked by `school_id`. The class identifier resolves from any device connected to the same backend; teacher-login and Socket.IO use that same room, not a copied fixture/config blob.
5. UI copy/invite/QR shares the identifier only. Internally `/c/<slug>` remains a route for compatibility. Identifier knowledge does not grant teacher, admin or support powers.
6. The active class-count and **sum** of active class capacities cannot exceed the school's manually assigned limits. Create/update allocation checks run inside `BEGIN IMMEDIATE`. Generic room edits cannot bypass the school path. Manager cannot buy/renew or increase school quotas.
7. Creator can edit school and manager credentials and recover a forgotten manager password. School deletion archives attached classrooms and preserves historical rows. Monitor groups real rooms by school and displays live student counts.
8. School/class identifiers survive a host/domain move if the SQLite data is moved intact. Use the same domain/DNS when possible; an APK pinned to a different domain requires reconfiguration/rebuild.

## Existing local data / old links

Production and local data are separate. No automatic import of untrusted localStorage into server-authoritative accounts is performed. Preserve a backup of real local data before any move. A reviewed migration must be prepared if such data exists; do not erase old app storage.

The old static encrypted-invitation parser and room-config compatibility route remain regression-tested for existing local snapshots, but the UI no longer publishes these as school links. They do not provide shared storage, central revocation or server authentication. In server mode, old invite parameters do not create accounts; only actual server records are used.

## Tests and installation

```sh
npm run typecheck
npm run test:node
npm run build:android:web
npm run test:browser
npm run build
npm run test:server-browser
```

The static browser suite retains keyboard/focus/IME regressions and explicit legacy handoff coverage. The production server-browser suite creates school → independent manager context → independent classroom context using identifiers only, plus server-delivered support. The server integration suite checks ownership isolation, permissions, competing allocations, password reset, restart persistence and archived admission denial.

Native Windows Server 2022 instructions, HTTPS, backup and operational acceptance criteria: [windows-server-install-fa.md](windows-server-install-fa.md). Neither automated suite is a physical Android/media/load test.
