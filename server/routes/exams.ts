import { Router } from 'express';
import { db } from '../db.ts';
import { requireAuth, requireStaff, type AuthedRequest } from '../auth.ts';

const router = Router();

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const exams = db
    .prepare(
      `SELECT e.*, u.name as creator_name,
        (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id) as questions_count,
        (SELECT COALESCE(SUM(points), 0) FROM exam_questions q WHERE q.exam_id = e.id) as max_score,
        (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id) as attempts_count
       FROM exams e JOIN users u ON u.id = e.creator_id ORDER BY e.id DESC`
    )
    .all();

  const myAttempts = db
    .prepare('SELECT * FROM exam_attempts WHERE user_id = ? ORDER BY id DESC')
    .all(req.user!.id);

  res.json({ exams, myAttempts });
});

router.get('/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!exam) {
    res.status(404).json({ error: 'آزمون یافت نشد.' });
    return;
  }
  const isStaff = req.user!.role === 'admin' || req.user!.role === 'operator' || req.user!.id === exam.creator_id;
  const rawQuestions = db
    .prepare('SELECT * FROM exam_questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC')
    .all(id) as Array<Record<string, unknown>>;

  const questions = rawQuestions.map((q) => ({
    ...q,
    options: JSON.parse(String(q.options_json || '[]')),
    correct_answer: isStaff ? q.correct_answer : undefined,
  }));

  const attempts = isStaff
    ? db.prepare('SELECT * FROM exam_attempts WHERE exam_id = ? ORDER BY id DESC').all(id)
    : db.prepare('SELECT * FROM exam_attempts WHERE exam_id = ? AND user_id = ? ORDER BY id DESC').all(id, req.user!.id);

  res.json({ exam, questions, attempts });
});

router.post('/', requireStaff, (req: AuthedRequest, res) => {
  const { title, description, duration_minutes, pass_score, shuffle_questions, room_id, course_id, questions } = req.body || {};
  if (!title || !String(title).trim()) {
    res.status(400).json({ error: 'عنوان آزمون الزامی است.' });
    return;
  }
  const examId = Number(
    db
      .prepare(
        `INSERT INTO exams (title, description, creator_id, room_id, course_id, duration_minutes, pass_score, shuffle_questions, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')`
      )
      .run(
        String(title).trim(),
        String(description || '').trim(),
        req.user!.id,
        room_id ? Number(room_id) : null,
        course_id ? Number(course_id) : null,
        Math.max(1, Number(duration_minutes) || 15),
        Math.max(0, Math.min(100, Number(pass_score) || 50)),
        shuffle_questions ? 1 : 0
      ).lastInsertRowid
  );

  const insertQ = db.prepare(
    `INSERT INTO exam_questions (exam_id, q_type, prompt, options_json, correct_answer, points, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  if (Array.isArray(questions)) {
    questions.forEach((q: Record<string, unknown>, idx: number) => {
      const qType = ['mcq', 'tf', 'essay'].includes(String(q.q_type)) ? String(q.q_type) : 'mcq';
      const opts = qType === 'tf' ? ['صحیح', 'غلط'] : qType === 'mcq' && Array.isArray(q.options) ? q.options : [];
      insertQ.run(
        examId,
        qType,
        String(q.prompt || '').trim(),
        JSON.stringify(opts),
        qType === 'essay' ? '' : String(q.correct_answer ?? '0'),
        Math.max(0.5, Number(q.points) || 1),
        idx + 1
      );
    });
  }

  res.status(201).json({ exam: db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) });
});

router.delete('/:id', requireStaff, (req, res) => {
  db.prepare('DELETE FROM exams WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/:id/submit', requireAuth, (req: AuthedRequest, res) => {
  const examId = Number(req.params.id);
  const { answers } = req.body || {};
  const ansMap: Record<string, string> = answers && typeof answers === 'object' ? answers : {};
  const questions = db
    .prepare('SELECT * FROM exam_questions WHERE exam_id = ?')
    .all(examId) as Array<{ id: number; q_type: string; correct_answer: string; points: number }>;

  if (questions.length === 0) {
    res.status(400).json({ error: 'این آزمون سوالی ندارد.' });
    return;
  }

  let autoScore = 0;
  let maxScore = 0;
  let hasEssay = false;
  for (const q of questions) {
    maxScore += q.points;
    if (q.q_type === 'essay') {
      hasEssay = true;
    } else if (String(ansMap[String(q.id)] ?? '') === String(q.correct_answer)) {
      autoScore += q.points;
    }
  }

  const status = hasEssay ? 'submitted' : 'graded';
  const id = Number(
    db
      .prepare(
        `INSERT INTO exam_attempts (exam_id, user_id, user_name, answers_json, auto_score, manual_score, total_score, max_score, status)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(examId, req.user!.id, req.user!.name, JSON.stringify(ansMap), autoScore, autoScore, maxScore, status).lastInsertRowid
  );
  const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(id);
  res.status(201).json({ attempt, hasEssay });
});

router.post('/attempts/:attemptId/grade', requireStaff, (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(attemptId) as
    | { id: number; auto_score: number; max_score: number }
    | undefined;
  if (!attempt) {
    res.status(404).json({ error: 'پاسخ‌نامه یافت نشد.' });
    return;
  }
  const scores: Record<string, number> = req.body?.essay_scores || {};
  const manualScore = Object.values(scores).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const total = Math.min(attempt.max_score, attempt.auto_score + manualScore);

  db.prepare(
    `UPDATE exam_attempts SET essay_scores_json = ?, manual_score = ?, total_score = ?, status = 'graded' WHERE id = ?`
  ).run(JSON.stringify(scores), manualScore, total, attemptId);

  res.json({ attempt: db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(attemptId) });
});

export default router;
