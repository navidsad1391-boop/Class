import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStandaloneClassPayload } from '../src/utils/classCreation.ts';

const teachers = [{ id: 2, name: 'معلم آزمایشی', email: 'teacher@example.test', role: 'operator' }];
const draft = { title: ' ریاضی ', slug: ' math ', teacher_id: '2', teacher_password: 'secret-test', student_count: '۳۰' };

test('sends the selected teacher login, never their short database ID or a fixed password', () => {
  const payload = buildStandaloneClassPayload(draft, teachers);
  assert.equal(payload.teacher_username, 'teacher@example.test');
  assert.equal(payload.teacher_name, teachers[0].name);
  assert.equal(payload.teacher_password, 'secret-test');
  assert.equal(payload.title, 'ریاضی');
  assert.equal(payload.slug, 'math');
});

test('accepts Persian, Arabic and ASCII whole-number student counts', () => {
  for (const count of ['۳۰', '٣٠', '30']) {
    assert.equal(buildStandaloneClassPayload({ ...draft, student_count: count }, teachers).student_count, 30);
  }
});

test('rejects missing/stale teachers rather than sending an empty login', () => {
  assert.throws(() => buildStandaloneClassPayload(draft, []), /معلم/);
  assert.throws(() => buildStandaloneClassPayload(draft, [{ ...teachers[0], role: 'school_manager' }]), /معلم/);
});

test('requires an explicit teacher password, valid capacity and title', () => {
  assert.throws(() => buildStandaloneClassPayload({ ...draft, teacher_password: '' }, teachers), /رمز/);
  assert.throws(() => buildStandaloneClassPayload({ ...draft, title: ' ' }, teachers), /عنوان/);
  for (const count of ['', '-1', '0', '۲.۵', 'abc', 'Infinity']) {
    assert.throws(() => buildStandaloneClassPayload({ ...draft, student_count: count }, teachers), /تعداد/);
  }
});
