# School links and real classrooms (Android 2.1.7)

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

The invitation is an AES-GCM encrypted **bootstrap snapshot**, with a PBKDF2-SHA256 password-derived key. It contains no plaintext password. It is not a centrally signed license or a continuously synchronized school database. Importing it never overwrites existing local manager credentials, capacities, purchases or classes. Someone holding the manager password is within this local snapshot's trust boundary. A shared authoritative backend is still required for centralized account revocation, authoritative billing and ongoing multi-device school administration; this change does not claim to provide those guarantees. Room metadata relay publication is best-effort, as for standalone rooms. Live media/network operation still requires connectivity and was not tested on physical Android hardware here.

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
