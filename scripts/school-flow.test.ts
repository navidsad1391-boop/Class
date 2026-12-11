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
const api = <T = any>(path: string, token: string | null = null, body?: unknown) => handleStaticApi<T>(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }, token);
async function login(email: string, password = '123456') { return api('/api/auth/login', null, { email, password }); }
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
  assert.equal((await api(`/api/rooms/${result.room.slug}/teacher-login`, null, { username: 'math-flow', password: 'math-flow-pass' })).mode, 'room_teacher');
  await assert.rejects(api(`/api/rooms/${result.room.slug}/teacher-login`, null, { username: 'math-flow', password: 'wrong' }));
  const roomsBefore = readDB().rooms.length;
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, slug: 'over-limit', student_count: 20 }), /سقف/);
  await assert.rejects(api('/api/school-classes', manager.token, { ...draft, school_id: 1 }), /خود/);
  assert.equal(readDB().rooms.length, roomsBefore, 'failed requests must not create orphan rooms');
  const second = await api('/api/school-classes', manager.token, { ...draft, student_count: 10 });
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
