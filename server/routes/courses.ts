import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, ASSIGNMENTS_DIR } from '../db.ts';
import { optionalAuth, requireAuth, requireStaff, type AuthedRequest } from '../auth.ts';

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ASSIGNMENTS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10) || '.bin';
    cb(null, `asg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } });

router.get('/', optionalAuth, (req: AuthedRequest, res) => {
  const courses = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM course_lessons l WHERE l.course_id = c.id) as lessons_count,
        (SELECT slug FROM rooms r WHERE r.id = c.room_id) as room_slug
       FROM courses c ORDER BY c.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  let enrolledIds = new Set<number>();
  if (req.user) {
    const rows = db.prepare('SELECT course_id FROM course_enrollments WHERE user_id = ?').all(req.user.id) as Array<{
      course_id: number;
    }>;
    enrolledIds = new Set(rows.map((r) => r.course_id));
  }

  res.json({
    courses: courses.map((c) => ({ ...c, enrolled: enrolledIds.has(Number(c.id)) })),
  });
});

router.get('/:id', optionalAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const course = db
    .prepare(
      `SELECT c.*, (SELECT slug FROM rooms r WHERE r.id = c.room_id) as room_slug FROM courses c WHERE c.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!course) {
    res.status(404).json({ error: 'دوره یافت نشد.' });
    return;
  }
  const lessons = db.prepare('SELECT * FROM course_lessons WHERE course_id = ? ORDER BY lesson_number ASC, id ASC').all(id);
  const isStaff = req.user && (req.user.role === 'admin' || req.user.role === 'operator' || req.user.id === course.instructor_id);
  const enrolled = req.user
    ? Boolean(db.prepare('SELECT id FROM course_enrollments WHERE course_id = ? AND user_id = ?').get(id, req.user.id))
    : false;
  const submissions = req.user
    ? isStaff
      ? db.prepare('SELECT * FROM course_submissions WHERE course_id = ? ORDER BY id DESC').all(id)
      : db.prepare('SELECT * FROM course_submissions WHERE course_id = ? AND user_id = ? ORDER BY id DESC').all(id, req.user.id)
    : [];

  res.json({ course: { ...course, enrolled }, lessons, submissions });
});

router.post('/', requireStaff, (req: AuthedRequest, res) => {
  const { title, subtitle, description, category, price, room_id, cover_gradient } = req.body || {};
  if (!title || !String(title).trim()) {
    res.status(400).json({ error: 'عنوان دوره الزامی است.' });
    return;
  }
  const gradients = [
    'from-cyan-600 via-sky-700 to-slate-900',
    'from-violet-600 via-purple-800 to-slate-900',
    'from-emerald-600 via-teal-800 to-slate-900',
    'from-amber-600 via-orange-800 to-slate-900',
  ];
  const id = Number(
    db
      .prepare(
        `INSERT INTO courses (title, subtitle, description, instructor_id, instructor_name, category, price, cover_gradient, room_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(title).trim(),
        String(subtitle || '').trim(),
        String(description || '').trim(),
        req.user!.id,
        req.user!.name,
        String(category || 'فناوری').trim(),
        Math.max(0, Number(price) || 0),
        cover_gradient || gradients[Math.floor(Math.random() * gradients.length)],
        room_id ? Number(room_id) : null
      ).lastInsertRowid
  );
  res.status(201).json({ course: db.prepare('SELECT * FROM courses WHERE id = ?').get(id) });
});

router.post('/:id/lessons', requireStaff, (req, res) => {
  const courseId = Number(req.params.id);
  const { title, content, assignment_prompt, duration_label } = req.body || {};
  if (!title) {
    res.status(400).json({ error: 'عنوان درس الزامی است.' });
    return;
  }
  const num = (db.prepare('SELECT COUNT(*) as c FROM course_lessons WHERE course_id = ?').get(courseId) as { c: number }).c + 1;
  const id = Number(
    db
      .prepare(
        `INSERT INTO course_lessons (course_id, lesson_number, title, content, assignment_prompt, duration_label)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(courseId, num, String(title).trim(), String(content || ''), String(assignment_prompt || ''), String(duration_label || '۴۵ دقیقه')).lastInsertRowid
  );
  res.status(201).json({ lesson: db.prepare('SELECT * FROM course_lessons WHERE id = ?').get(id) });
});

router.post('/:id/enroll', requireAuth, (req: AuthedRequest, res) => {
  const courseId = Number(req.params.id);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId) as
    | { id: number; title: string; price: number }
    | undefined;
  if (!course) {
    res.status(404).json({ error: 'دوره یافت نشد.' });
    return;
  }
  const already = db.prepare('SELECT id FROM course_enrollments WHERE course_id = ? AND user_id = ?').get(courseId, req.user!.id);
  if (already) {
    res.json({ ok: true, alreadyEnrolled: true });
    return;
  }

  let discount = 0;
  const code = String(req.body?.coupon_code || '').trim().toUpperCase();
  if (code && course.price > 0) {
    const c = db
      .prepare(`SELECT * FROM coupons WHERE code = ? AND active = 1 AND (applies_to = 'all' OR applies_to = 'courses')`)
      .get(code) as { id: number; discount_type: string; discount_value: number; max_uses: number; used_count: number } | undefined;
    if (c && c.used_count < c.max_uses) {
      discount = c.discount_type === 'percent' ? Math.round((course.price * c.discount_value) / 100) : Math.min(course.price, c.discount_value);
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(c.id);
    }
  }

  const finalPrice = Math.max(0, course.price - discount);
  db.prepare(`INSERT INTO course_enrollments (course_id, user_id, paid_amount, coupon_code) VALUES (?, ?, ?, ?)`).run(
    courseId,
    req.user!.id,
    finalPrice,
    discount > 0 ? code : ''
  );
  db.prepare('UPDATE courses SET students_count = students_count + 1 WHERE id = ?').run(courseId);

  let invoice = null;
  if (finalPrice > 0) {
    const invNum = `INV-1405-${Math.floor(2000 + Math.random() * 7999)}`;
    const track = `NC-${Math.floor(10000000 + Math.random() * 89999999)}`;
    const invId = Number(
      db
        .prepare(
          `INSERT INTO invoices (invoice_number, user_id, buyer_name, buyer_email, items_json, subtotal, discount_amount, coupon_code, tax_amount, total_amount, tracking_code, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'paid')`
        )
        .run(
          invNum,
          req.user!.id,
          req.user!.name,
          req.user!.email,
          JSON.stringify([{ title: `ثبت‌نام دوره: ${course.title}`, qty: 1, price: course.price }]),
          course.price,
          discount,
          discount > 0 ? code : '',
          finalPrice,
          track
        ).lastInsertRowid
    );
    invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invId);
  }

  res.status(201).json({ ok: true, paidAmount: finalPrice, discount, invoice });
});

router.post('/:id/lessons/:lessonId/submit', requireAuth, upload.single('file'), (req: AuthedRequest, res) => {
  const courseId = Number(req.params.id);
  const lessonId = Number(req.params.lessonId);
  const note = String(req.body?.note || '').trim();
  const file = req.file;
  const origName = file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : '';
  const id = Number(
    db
      .prepare(
        `INSERT INTO course_submissions (course_id, lesson_id, user_id, user_name, note, file_url, file_name, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        courseId,
        lessonId,
        req.user!.id,
        req.user!.name,
        note,
        file ? `/uploads/assignments/${file.filename}` : '',
        origName
      ).lastInsertRowid
  );
  res.status(201).json({ submission: db.prepare('SELECT * FROM course_submissions WHERE id = ?').get(id) });
});

router.post('/submissions/:subId/review', requireStaff, upload.single('file'), (req, res) => {
  const subId = Number(req.params.subId);
  const { feedback_text, grade, status } = req.body || {};
  const file = req.file;
  const origName = file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : '';
  const st = ['reviewed', 'approved'].includes(status) ? status : 'reviewed';

  const existing = db.prepare('SELECT feedback_video_url, feedback_file_name FROM course_submissions WHERE id = ?').get(subId) as
    | { feedback_video_url: string; feedback_file_name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'تکلیف یافت نشد.' });
    return;
  }

  db.prepare(
    `UPDATE course_submissions SET feedback_text = ?, grade = ?, status = ?, feedback_video_url = ?, feedback_file_name = ?, reviewed_at = datetime('now') WHERE id = ?`
  ).run(
    String(feedback_text || '').trim(),
    String(grade || '').trim(),
    st,
    file ? `/uploads/assignments/${file.filename}` : existing.feedback_video_url,
    file ? origName : existing.feedback_file_name,
    subId
  );
  res.json({ submission: db.prepare('SELECT * FROM course_submissions WHERE id = ?').get(subId) });
});

export default router;
