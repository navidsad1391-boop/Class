import { Router } from 'express';
import { db } from '../db.ts';
import { requireAuth, type AuthedRequest } from '../auth.ts';

const router = Router();

router.get('/groups', requireAuth, (_req, res) => {
  const groups = db
    .prepare(
      `SELECT g.*, (SELECT COUNT(*) FROM social_posts p WHERE p.group_id = g.id) as posts_count FROM social_groups g ORDER BY g.id ASC`
    )
    .all();
  res.json({ groups });
});

router.post('/groups', requireAuth, (req: AuthedRequest, res) => {
  const { name, description, icon } = req.body || {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'نام گروه الزامی است.' });
    return;
  }
  const id = Number(
    db
      .prepare('INSERT INTO social_groups (name, description, icon, created_by, members_count) VALUES (?, ?, ?, ?, 1)')
      .run(String(name).trim(), String(description || '').trim(), String(icon || '💬'), req.user!.id).lastInsertRowid
  );
  res.status(201).json({ group: db.prepare('SELECT * FROM social_groups WHERE id = ?').get(id) });
});

router.get('/groups/:groupId/posts', requireAuth, (req: AuthedRequest, res) => {
  const groupId = Number(req.params.groupId);
  const posts = db
    .prepare('SELECT * FROM social_posts WHERE group_id = ? ORDER BY is_pinned DESC, id DESC')
    .all(groupId) as Array<Record<string, unknown>>;

  const likedRows = db.prepare('SELECT post_id FROM social_likes WHERE user_id = ?').all(req.user!.id) as Array<{
    post_id: number;
  }>;
  const likedSet = new Set(likedRows.map((r) => r.post_id));

  const enriched = posts.map((p) => ({
    ...p,
    liked: likedSet.has(Number(p.id)),
    comments: db.prepare('SELECT * FROM social_comments WHERE post_id = ? ORDER BY id ASC').all(Number(p.id)),
  }));
  res.json({ posts: enriched });
});

router.post('/groups/:groupId/posts', requireAuth, (req: AuthedRequest, res) => {
  const groupId = Number(req.params.groupId);
  const { content, attachment_url, attachment_name } = req.body || {};
  if (!content || !String(content).trim()) {
    res.status(400).json({ error: 'متن پست نمی‌تواند خالی باشد.' });
    return;
  }
  const id = Number(
    db
      .prepare(
        `INSERT INTO social_posts (group_id, author_id, author_name, author_role, author_color, content, attachment_url, attachment_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        groupId,
        req.user!.id,
        req.user!.name,
        req.user!.role,
        req.user!.avatar_color,
        String(content).trim(),
        String(attachment_url || ''),
        String(attachment_name || '')
      ).lastInsertRowid
  );
  const post = db.prepare('SELECT * FROM social_posts WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ post: { ...post, liked: false, comments: [] } });
});

router.post('/posts/:postId/like', requireAuth, (req: AuthedRequest, res) => {
  const postId = Number(req.params.postId);
  const exists = db.prepare('SELECT 1 FROM social_likes WHERE post_id = ? AND user_id = ?').get(postId, req.user!.id);
  if (exists) {
    db.prepare('DELETE FROM social_likes WHERE post_id = ? AND user_id = ?').run(postId, req.user!.id);
    db.prepare('UPDATE social_posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(postId);
  } else {
    db.prepare('INSERT INTO social_likes (post_id, user_id) VALUES (?, ?)').run(postId, req.user!.id);
    db.prepare('UPDATE social_posts SET likes_count = likes_count + 1 WHERE id = ?').run(postId);
  }
  const row = db.prepare('SELECT likes_count FROM social_posts WHERE id = ?').get(postId) as { likes_count: number };
  res.json({ liked: !exists, likes_count: row?.likes_count || 0 });
});

router.post('/posts/:postId/pin', requireAuth, (req, res) => {
  const postId = Number(req.params.postId);
  db.prepare('UPDATE social_posts SET is_pinned = CASE WHEN is_pinned = 1 THEN 0 ELSE 1 END WHERE id = ?').run(postId);
  res.json({ post: db.prepare('SELECT * FROM social_posts WHERE id = ?').get(postId) });
});

router.post('/posts/:postId/comments', requireAuth, (req: AuthedRequest, res) => {
  const postId = Number(req.params.postId);
  const content = String(req.body?.content || '').trim();
  if (!content) {
    res.status(400).json({ error: 'متن دیدگاه الزامی است.' });
    return;
  }
  const id = Number(
    db
      .prepare('INSERT INTO social_comments (post_id, author_id, author_name, content) VALUES (?, ?, ?, ?)')
      .run(postId, req.user!.id, req.user!.name, content).lastInsertRowid
  );
  res.status(201).json({ comment: db.prepare('SELECT * FROM social_comments WHERE id = ?').get(id) });
});

router.delete('/posts/:postId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM social_posts WHERE id = ?').run(Number(req.params.postId));
  res.json({ ok: true });
});

export default router;
