# School links and real classrooms (Android 2.1.9)

## Flow

1. Platform admin (`admin`) or creator (`creator`) creates a school with explicit capacities and manager credentials.
2. Creator shares the **school** link (`#/manager-gate?school=…&invite=…`), not a `/c/…` classroom link.
3. Manager pastes the complete school link and enters their username/password. In static mode, the encrypted invitation bootstraps that account/school into the manager APK's separate storage before authentication.
4. Only the manager workspace offers school-class creation. The manager types the teacher's dedicated classroom username/password directly; there is no teacher selector in that form. Standalone-class creation is unchanged.
5. A school-class record now has a linked real room (`room_id`), using the same room config, teacher-login and cloud publication mechanisms as working standalone rooms. The displayed class link carries its room config as a fallback for another device, so it does not depend on a successful anonymous relay lookup just to open the lobby.

## Existing data

- Existing schools can generate an encrypted school invitation using **آماده‌سازی لینک مدرسه** and the current manager password. This does not recreate the school.
- Legacy school-class rows are materialized into real rooms once when their authorized class list is loaded. The canonical slug and room ID are persisted to avoid duplicate rooms on reload.
- Migration never puts the manager's account password verifier in a public classroom config. Managers must set dedicated teacher credentials using **تنظیم ورود معلم کلاس** for migrated rows.
- Changing teacher credentials updates the real room config; deleting a school-class archives its linked local room and publishes the archived config.

## Static-mode boundaries

The invitation is an AES-GCM encrypted **bootstrap snapshot**, with a PBKDF2-SHA256 password-derived key. It contains no plaintext password. It is not a centrally signed license or a continuously synchronized school database. Reopening the same revision preserves local state. An explicitly opened newer revision with the same school identity can update the school name/slug, manager credentials and school limits without replacing class records. Older revisions are rejected on devices that have already imported a newer revision. A legacy invitation gets its update identity from the previously shared encrypted code. Someone holding the manager password is within this local snapshot's trust boundary. A shared authoritative backend is still required for centralized account revocation, authoritative billing and ongoing multi-device school administration; this change does not claim to provide those guarantees. Room metadata relay publication is best-effort, as for standalone rooms. Live media/network operation still requires connectivity and was not tested on physical Android hardware here.

## Regression tests

```bash
npm run typecheck
node --import tsx --test scripts/class-creation.test.ts scripts/school-flow.test.ts
npm run build:android:web
npx playwright install --with-deps chromium
npm run test:browser
```

The browser suite tests creator → separate manager browser context → third classroom browser context, with external HTTP traffic blocked. It also retains the input/focus/IME regressions and the working standalone-class flow. This is browser emulation, not a physical Android test.

School creation uses the same `canCreateSchools` role policy in the workspace and static API. APK edition alone never grants this permission; school managers, operators, students and unauthenticated users cannot create schools.


## Capacity and permissions (2.1.8)

- School `max_classes_override` is the maximum number of active class rooms, not seats.
- School `max_students_override` is the total student-seat allocation across active classrooms. For example, a school with 3 rooms and 90 total seats can allocate 30 + 30 + 30, not 90 seats per room.
- Each class has just one editable participant-capacity input. The legacy `student_count` remains for storage compatibility only; it is neither an input nor the allocation used for quotas.
- Create, capacity edit and inactive→active transitions all check both school limits. A limit reduction below existing allocations is rejected, including through the alternate admin limit endpoint.
- Room links carry the student capacity as `ms`, separately from camera limits (`mc`). Legacy school rooms acquire the capacity without changing IDs. Static-room admission checks known peers, and the live host/moderator rejects new students when the configured student seats are full; teachers/operators are excluded. This is cooperative static-mode enforcement, not tamper-proof, server-authoritative admission.
- School managers cannot purchase/renew a subscription or edit school/global limits through supported API routes. Billing writes require a creator/admin in the static backend and Express billing router. Managers cannot bypass school quotas through standalone room creation or the generic room editor.
- Creator/admin has **ویرایش مدرسه و ورود مدیر** for school name, slug, room/student limits, expiry metadata, manager name/login and optional password reset. Blank password preserves the old password. A new password creates a fresh encrypted link immediately; otherwise prepare a new invitation with the current password. Neither path reveals the old password.
- Copy and send the updated school link after editing. The manager opens it and signs in with the updated credentials. Existing manager-created classrooms remain intact. A reduced school limit that conflicts with the manager's local classes is refused rather than deleting them.
- The Express application does not currently implement the static school administration/import endpoints. Merely adding hosting or setting a custom server URL is not a migration to a shared school database; implement/migrate those endpoints and authoritative storage before promising central synchronization or revocation.

## Hosting and branded URLs

A website always needs an address. To avoid a GitHub hostname in shared school/student links, deploy the built app under an owned domain or a hosting-provider subdomain and generate links from that origin. A bought domain is not mandatory if a provider supplies a subdomain. No domain or hosting migration is configured in this change. Android's allowed origins/deep links and its embedded app's outgoing public-link base must also be updated for the chosen host; replacing the web host alone does not rewrite existing links or APK settings. Raw-IP links are technically possible but are unsuitable as a substitute for normal HTTPS hosting. An address change does not conceal the repository, and metadata relays/media still use third-party network services.


For the single-creator bootstrap, explicit admin permissions, support-session constraints and current server deployment/parity limits, see [platform-administration.md](platform-administration.md). The old admin role alone no longer grants school creation or classroom entry; the corresponding capability must be assigned by the creator.
