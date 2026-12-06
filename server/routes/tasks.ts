import { Router } from 'express';
import { db } from '../db.ts';
import { requireAuth, type AuthedRequest } from '../auth.ts';

const router = Router();

function formatTask(row: Record<string, unknown>) {
  return {
    ...row,
    tags: JSON.parse(String(row.tags_json || '[]')),
    checklist: JSON.parse(String(row.checklist_json || '[]')),
  };
}

router.get('/', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM tasks ORDER BY sort_order ASC, id DESC').all() as Array<Record<string, unknown>>;
  res.json({ tasks: rows.map(formatTask) });
});

router.post('/', requireAuth, (req: AuthedRequest, res) => {
  const { title, description, status, priority, assignee_name, tags, checklist, due_date } = req.body || {};
  if (!title || !String(title).trim()) {
    res.status(400).json({ error: 'عنوان تسک الزامی است.' });
    return;
  }
  const st = ['todo', 'in_progress', 'review', 'done'].includes(status) ? status : 'todo';
  const pr = ['urgent', 'high', 'medium', 'low'].includes(priority) ? priority : 'medium';
  const id = Number(
    db
      .prepare(
        `INSERT INTO tasks (title, description, status, priority, assignee_name, tags_json, checklist_json, due_date, creator_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(title).trim(),
        String(description || '').trim(),
        st,
        pr,
        String(assignee_name || req.user!.name).trim(),
        JSON.stringify(Array.isArray(tags) ? tags : []),
        JSON.stringify(Array.isArray(checklist) ? checklist : []),
        String(due_date || '').trim(),
        req.user!.id
      ).lastInsertRowid
  );
  const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ task: formatTask(created) });
});

router.patch('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'تسک یافت نشد.' });
    return;
  }
  const { title, description, status, priority, assignee_name, tags, checklist, due_date } = req.body || {};
  db.prepare(
    `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_name = ?, tags_json = ?, checklist_json = ?, due_date = ? WHERE id = ?`
  ).run(
    title !== undefined ? String(title).trim() : String(existing.title ?? ''),
    description !== undefined ? String(description).trim() : String(existing.description ?? ''),
    status && ['todo', 'in_progress', 'review', 'done'].includes(status) ? String(status) : String(existing.status ?? 'todo'),
    priority && ['urgent', 'high', 'medium', 'low'].includes(priority) ? String(priority) : String(existing.priority ?? 'medium'),
    assignee_name !== undefined ? String(assignee_name).trim() : String(existing.assignee_name ?? ''),
    Array.isArray(tags) ? JSON.stringify(tags) : String(existing.tags_json ?? '[]'),
    Array.isArray(checklist) ? JSON.stringify(checklist) : String(existing.checklist_json ?? '[]'),
    due_date !== undefined ? String(due_date).trim() : String(existing.due_date ?? ''),
    id
  );
  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ task: formatTask(updated) });
});

router.delete('/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

export default router;
