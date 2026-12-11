import { administrationFixture } from '../tests/fixtures/administration.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleStaticApi } from '../src/utils/staticBackend.ts';
import { decryptSchoolInvite, encryptSchoolInvite, parseSchoolEntry, schoolEntryPath } from '../src/utils/schoolInvite.ts';
import { hashPasswordSalted } from '../src/utils/hash.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
}, configurable: true });
Object.defineProperty(globalThis, 'WebSocket', { value: class { constructor() { throw new Error('Test: network disabled'); } }, configurable: true });
globalThis.fetch = async () => { throw new Error('Test: network disabled'); };
const api = async <T = any>(path: string, token: string | null = null, body?: unknown) => {
  await handleStaticApi('/api/health');
  store.set('novara_static_db_v1', JSON.stringify(administrationFixture(JSON.parse(store.get('novara_static_db_v1')!))));
  return handleStaticApi<T>(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }, token);
};
async function login(email: string, password = '123456') { if (email === 'creator@novara.ir') { email = 'navid.sad.1391'; password = 'test-creator-password'; } return api('/api/auth/login', null, { email, password }); }
const readDB = () => JSON.parse(store.get('novara_static_db_v1')!);
const schoolBody = { name: 'مدرسه آزمایشی', slug: 'flow-school', max_classes: 2, max_students: 40, manager_name: 'مدیر', manager_login: 'flow-manager@example.test', manager_password: 'manager-flow-pass' };

test('school invitations are password-encrypted, tamper-resistant and are not classroom links', async () => {
  const data = { v: 1 as const, school: { name: 'مدرسه', slug: 'test-school', max_classes: 2, max_students: 40 }, manager: { name: 'مدیر', email: 'manager@example.test', salt: 'test-salt', pass_hash: hashPasswordSalted('test-salt', 'secret-pass') } };
  const invite = await encryptSchoolInvite(data, 'secret-pass');
  assert.deepEqual(await decryptSchoolInvite(invite, 'secret-pass'), data);
  await assert.rejects(decryptSchoolInvite(invite, 'wrong-pass'));
  await assert.rejects(decryptSchoolInvite(invite.slice(0, -10), 'secret-pass'));
  const path = schoolEntryPath({ slug: 'test-school', invite_code: invite });
  assert(!path.includes('secret-pass'));
  assert.deepEqual(parseSchoolEntry(`https://example.test/Class/#${path}`), { code: 'test-school', invite });
  assert.throws(() => parseSchoolEntry('https://example.test/Class/#/c/not-a-school'), /اتاق/);
});

test('fresh manager storage imports the school, creates a real room, and enforces capacities', async () => {
  store.clear();
  const creator = await login('creator@novara.ir');
  const created = await api('/api/schools', creator.token, schoolBody);
  assert(created.school.invite_code);
  assert.equal(readDB().rooms.filter((room: any) => room.school_id === created.school.id).length, 0);
  const invite = created.school.invite_code;
  store.clear(); // Separate phone/APK: no shared users, tokens or school IDs.
  await assert.rejects(api('/api/school-invites/import', null, { invite, login: schoolBody.manager_login, password: 'bad-pass' }));
  await api('/api/school-invites/import', null, { invite, login: schoolBody.manager_login, password: schoolBody.manager_password });
  const manager = await login(schoolBody.manager_login, schoolBody.manager_password);
  const { schools } = await api('/api/schools', manager.token);
  assert.equal(schools.length, 1);
  assert.equal(schools[0].slug, 'flow-school');
  const draft = { school_id: schools[0].id, title: 'ریاضی', slug: 'flow-math', teacher_name: 'معلم ریاضی', teacher_username: 'math-flow', teacher_password: 'math-flow-pass', student_count: 25, max_students: 30 };
  const result = await api('/api/school-classes', manager.token, draft);
  assert(result.class.room_id);
  assert.equal(result.class.teacher_id, null);
  assert.equal(result.class.slug, result.room.slug);
  const fetched = await api(`/api/rooms/${result.room.slug}`, manager.token);
  assert.equal(fetched.provisional, false);
  assert.equal(fetched.room.title, 'ریاضی');
  assert.equal(fetched.room.school_name, schoolBody.name);
  assert.equal(fetched.room.max_students, 30);
  assert.equal((await api(`/api/rooms/${result.room.slug}/teacher-login`, null, { username: 'math-flow', password: 'math-flow-pass' })).mode, 'room_teacher');
  await assert.rejects(api(`/api/rooms/${result.room.slug}/teacher-login`, null, { username: 'math-flow', password: 'wrong' }));
  const roomsBefore = readDB().rooms.length;
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, slug: 'over-limit', student_count: 0 }), /ظرفیت/);
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, school_id: 1 }), /خود/);
  assert.equal(readDB().rooms.length, roomsBefore, 'failed requests must not create orphan rooms');
  const second = await api('/api/school-classes', manager.token, { ...draft, max_students: 10, student_count: 0 });
  assert.notEqual(second.class.slug, result.class.slug, 'duplicate slugs must resolve to distinct real rooms');
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, student_count: 1 }), /سقف/);
  const beforeReimport = readDB().schoolClasses.length;
  await api('/api/school-invites/import', null, { invite, login: schoolBody.manager_login, password: schoolBody.manager_password });
  assert.equal(readDB().schoolClasses.length, beforeReimport, 'reopening invitation must preserve manager changes');
});

test('legacy school classes are repaired once, and deletion archives their real room', async () => {
  store.clear();
  const manager = await login('manager@novara.ir');
  const db = readDB();
  db.schoolClasses.push({ id: ++db.nextId, school_id: 2, title: 'کلاس قدیمی', slug: 'legacy-math', teacher_id: null, student_count: 1, max_students: 20, status: 'active', created_at: new Date().toISOString() });
  store.set('novara_static_db_v1', JSON.stringify(db));
  const list = await api('/api/school-classes?school_id=2', manager.token);
  const legacy = list.classes.find((item: any) => item.title === 'کلاس قدیمی');
  assert(legacy.room_id);
  assert(legacy.share_code);
  assert.equal((await api(`/api/rooms/${legacy.slug}`, manager.token)).provisional, false);
  const roomCount = readDB().rooms.length;
  await api('/api/school-classes?school_id=2', manager.token);
  assert.equal(readDB().rooms.length, roomCount, 'reloading must not duplicate rooms');
  assert.equal(readDB().rooms.find((room: any) => room.id === legacy.room_id).teacher_pass_hash, '', 'migration must never publish the manager account password verifier');
  await handleStaticApi(`/api/school-classes/${legacy.id}`, { method: 'PUT', body: JSON.stringify({ teacher_username: 'legacy-teacher', teacher_password: 'new-legacy-pass' }) }, manager.token);
  assert.equal((await api(`/api/rooms/${legacy.slug}/teacher-login`, null, { username: 'legacy-teacher', password: 'new-legacy-pass' })).mode, 'room_teacher');
  await handleStaticApi(`/api/school-classes/${legacy.id}`, { method: 'DELETE' }, manager.token);
  assert.equal(readDB().rooms.find((room: any) => room.id === legacy.room_id).status, 'archived');
});


test('existing schools can get an encrypted school link without recreation', async () => {
  store.clear();
  const creator = await login('creator@novara.ir');
  const count = readDB().schools.length;
  await assert.rejects(api('/api/schools/2/invite', creator.token, { manager_password: 'wrong' }));
  const result = await api('/api/schools/2/invite', creator.token, { manager_password: '123456' });
  const data = await decryptSchoolInvite(result.school.invite_code, '123456');
  assert.equal(data.school.slug, 'manager-school');
  assert.equal(readDB().schools.length, count);
  await assert.rejects(api('/api/school-classes', null, { school_id: 2 }), /وارد/);
  await assert.rejects(api('/api/school-classes?school_id=2'), /مجاز/);
});

test('platform admin can create schools; school managers and teachers cannot', async () => {
  store.clear();
  const admin = await login('admin@novara.ir');
  const created = await api('/api/schools', admin.token, schoolBody);
  assert.equal(created.school.name, schoolBody.name);
  assert(created.school.invite_code);
  const manager = await login('manager@novara.ir');
  const teacher = await login('teacher@novara.ir');
  for (const token of [manager.token, teacher.token, null]) {
    await assert.rejects(api('/api/schools', token, { ...schoolBody, slug: 'forbidden-school' }), /فقط مدیر سیستم یا سازنده/);
  }
  assert.equal(readDB().schools.filter((school: any) => school.slug === 'forbidden-school').length, 0);
});

const put = (path: string, token: string, body: unknown) => handleStaticApi<any>(path, { method: 'PUT', body: JSON.stringify(body) }, token);

test('managers cannot buy subscriptions, alter global limits or bypass school room quotas', async () => {
  store.clear();
  const manager = await login('manager@novara.ir');
  const before = store.get('novara_static_db_v1');
  for (const path of ['/api/admin/schools/2/package', '/api/admin/schools/2/limit', '/api/schools/2', '/api/enterprise/branding']) {
    await assert.rejects(put(path, manager.token, { package_id: 3, max_classes_override: 9999, max_students_override: 9999, max_concurrent_users: 9999 }), /فقط/);
  }
  for (const path of ['/api/billing/checkout', '/api/billing/coupons', '/api/rooms', '/api/rooms/quick-create']) {
    await assert.rejects(api(path, manager.token, { title: 'bypass', amount: 0 }), /فقط|مدیر مدرسه/);
  }
  assert.equal(store.get('novara_static_db_v1'), before, 'denied operations must not change persisted state');
});

test('capacity allocations apply to create, edit and reactivation, never legacy enrollment counts', async () => {
  store.clear();
  const creator = await login('creator@novara.ir');
  const { school } = await api('/api/schools', creator.token, schoolBody);
  const manager = await login(schoolBody.manager_login, schoolBody.manager_password);
  const draft = { school_id: school.id, title: 'ریاضی', teacher_username: 'math', teacher_password: 'math-pass', max_students: 30, student_count: 0 };
  const first = await api('/api/school-classes', manager.token, draft);
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, max_students: 11 }), /ظرفیت/);
  const second = await api('/api/school-classes', manager.token, { ...draft, max_students: 10 });
  for (const capacity of [11, 0, -1, 1.5, 'NaN']) await assert.rejects(put(`/api/school-classes/${second.class.id}`, manager.token, { max_students: capacity }));
  const changed = await put(`/api/school-classes/${first.class.id}`, manager.token, { max_students: 25, student_count: -999 });
  assert.equal(changed.class.student_count, 0);
  assert.equal(readDB().rooms.find((item: any) => item.id === first.class.room_id).max_students, 25);
  const { decodeRoomConfig } = await import('../src/utils/roomLink.ts');
  assert.equal(decodeRoomConfig(changed.class.share_code)?.ms, 25);
  await put(`/api/school-classes/${second.class.id}`, manager.token, { status: 'draft', max_students: 20 });
  await assert.rejects(put(`/api/school-classes/${second.class.id}`, manager.token, { status: 'active' }), /ظرفیت/);
  await assert.rejects(put(`/api/schools/${school.id}`, creator.token, { max_students_override: 24 }), /ظرفیت/);
  await assert.rejects(put(`/api/admin/schools/${school.id}/limit`, creator.token, { max_students_override: 24, max_classes_override: 2 }), /ظرفیت/);
  await put(`/api/school-classes/${second.class.id}`, manager.token, { status: 'active', max_students: 15 });
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, max_students: 1 }), /سقف/);
});

test('school edits reset forgotten manager credentials and hand off a newer link without deleting existing classrooms', async () => {
  store.clear();
  const creator = await login('creator@novara.ir');
  const created = await api('/api/schools', creator.token, schoolBody);
  const creatorStorage = new Map(store);
  store.clear();
  await api('/api/school-invites/import', null, { invite: created.school.invite_code, login: schoolBody.manager_login, password: schoolBody.manager_password });
  const manager = await login(schoolBody.manager_login, schoolBody.manager_password);
  const classroom = await api('/api/school-classes', manager.token, { school_id: (await api('/api/schools', manager.token)).schools[0].id, title: 'preserved', teacher_username: 'teacher-preserved', teacher_password: 'teacher-secret', max_students: 20 });
  const managerStorage = new Map(store);
  store.clear(); for (const [k, v] of creatorStorage) store.set(k, v);
  const edited = await put(`/api/schools/${created.school.id}`, creator.token, { name: 'مدرسه ویرایش‌شده', slug: 'renamed-school', manager_name: 'مدیر جدید', manager_login: 'renamed-manager', manager_password: 'new-manager-secret', max_classes_override: 3, max_students_override: 60 });
  await assert.rejects(login(schoolBody.manager_login, schoolBody.manager_password));
  assert((await login('renamed-manager', 'new-manager-secret')).token);
  const data = await decryptSchoolInvite(edited.school.invite_code, 'new-manager-secret');
  assert.equal(data.school.max_students, 60);
  assert.equal(data.school.revision, 2);
  assert(!edited.school.invite_code.includes('new-manager-secret'));
  store.clear(); for (const [k, v] of managerStorage) store.set(k, v);
  await api('/api/school-invites/import', null, { invite: edited.school.invite_code, login: 'renamed-manager', password: 'new-manager-secret' });
  assert((await login('renamed-manager', 'new-manager-secret')).token);
  const db = readDB();
  assert.equal(db.schools.filter((item: any) => item.slug === 'renamed-school').length, 1);
  assert(db.schoolClasses.some((item: any) => item.id === classroom.class.id));
  assert.equal(db.rooms.find((item: any) => item.id === classroom.class.room_id).school_name, 'مدرسه ویرایش‌شده');
  await assert.rejects(api('/api/school-invites/import', null, { invite: created.school.invite_code, login: schoolBody.manager_login, password: schoolBody.manager_password }), /قدیمی/);
});

test('school editing preserves a blank password and rejects duplicate logins and invalid totals atomically', async () => {
  store.clear();
  const admin = await login('admin@novara.ir');
  const created = await api('/api/schools', admin.token, schoolBody);
  for (const body of [{ manager_login: 'admin@novara.ir' }, { slug: 'manager-school' }, { name: '' }, { max_students_override: -1 }, { max_classes_override: 1.5 }, { manager_password: 'a' }]) {
    const before = store.get('novara_static_db_v1');
    await assert.rejects(put(`/api/schools/${created.school.id}`, admin.token, body));
    assert.equal(store.get('novara_static_db_v1'), before);
  }
  const edited = await put(`/api/schools/${created.school.id}`, admin.token, { name: 'تغییر نام', manager_password: '' });
  assert.equal(edited.school.invite_code, undefined);
  assert((await login(schoolBody.manager_login, schoolBody.manager_password)).token);
  const regenerated = await api(`/api/schools/${created.school.id}/invite`, admin.token, { manager_password: schoolBody.manager_password });
  assert.equal((await decryptSchoolInvite(regenerated.school.invite_code, schoolBody.manager_password)).school.name, 'تغییر نام');
});

test('participant limits exclude teachers/operators and survive portable config encoding', async () => {
  const { studentCapacityFull } = await import('../src/utils/schoolCapacity.ts');
  const { encodeRoomConfig, decodeRoomConfig } = await import('../src/utils/roomLink.ts');
  const participants = [{ socketId: 'h', role: 'host' }, { socketId: 'o', role: 'operator' }, { socketId: 'a', role: 'guest' }];
  assert.equal(studentCapacityFull(1, participants, 'new'), true);
  assert.equal(studentCapacityFull(1, participants, 'a'), false);
  assert.equal(studentCapacityFull(2, participants), false);
  assert.equal(studentCapacityFull(undefined, participants), false);
  const config = { v: 1 as const, s: 'math', t: 'Math', sa: 'salt', rk: 'relay', rt: 'class' as const, mc: 4, ms: 30, ag: 1 as const, re: 1 as const };
  assert.equal(decodeRoomConfig(encodeRoomConfig(config))?.ms, 30);
});

test('2.1.7 invitation snapshots accept a matching upgraded reset link without duplicating the school', async () => {
  store.clear();
  const creator = await login('creator@novara.ir');
  const created = await api('/api/schools', creator.token, schoolBody);
  const legacy = await decryptSchoolInvite(created.school.invite_code, schoolBody.manager_password);
  delete legacy.school.identity; delete legacy.school.revision;
  const code = await encryptSchoolInvite(legacy, schoolBody.manager_password);
  const db = readDB();
  const school = db.schools.find((item: any) => item.id === created.school.id);
  delete school.invite_identity; delete school.invite_revision; school.invite_code = code;
  store.set('novara_static_db_v1', JSON.stringify(db));
  const creatorStore = new Map(store);
  store.clear();
  await api('/api/school-invites/import', null, { invite: code, login: schoolBody.manager_login, password: schoolBody.manager_password });
  const managerStore = new Map(store);
  store.clear(); for (const [k, v] of creatorStore) store.set(k, v);
  const updated = await put(`/api/schools/${school.id}`, creator.token, { manager_password: 'upgraded-password' });
  store.clear(); for (const [k, v] of managerStore) store.set(k, v);
  await api('/api/school-invites/import', null, { invite: updated.school.invite_code, login: schoolBody.manager_login, password: 'upgraded-password' });
  assert((await login(schoolBody.manager_login, 'upgraded-password')).token);
  assert.equal(readDB().schools.filter((item: any) => item.slug === schoolBody.slug).length, 1);
});
