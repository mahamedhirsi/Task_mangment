const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { authRequired } = require('../middleware/auth');

const createSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional().default(''),
  status: z.enum(['todo', 'in_progress', 'done']).optional().default('todo'),
  priority: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

const updateSchema = createSchema.partial();

function canAccess(reqUser, rowUserId) {
  return reqUser.role === 'admin' || Number(reqUser.id) === Number(rowUserId);
}

// List (own tasks)
router.get('/', authRequired, async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const [rows] = await pool.query(
      isAdmin
        ? 'SELECT * FROM tasks ORDER BY updated_at DESC'
        : 'SELECT * FROM tasks WHERE user_id = :user_id ORDER BY updated_at DESC',
      isAdmin ? {} : { user_id: req.user.id }
    );
    res.json({ items: rows });
  } catch (err) { next(err); }
});

// Get one
router.get('/:id', authRequired, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.query('SELECT * FROM tasks WHERE id = :id LIMIT 1', { id });
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    const t = rows[0];
    if (!canAccess(req.user, t.user_id)) return res.status(403).json({ error: 'Forbidden' });
    res.json({ item: t });
  } catch (err) { next(err); }
});

// Create
router.post('/', authRequired, async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const [result] = await pool.query(
      `INSERT INTO tasks (user_id, title, description, status, priority, due_date)
       VALUES (:user_id, :title, :description, :status, :priority, :due_date)`,
      {
        user_id: req.user.id,
        title: data.title,
        description: data.description ?? '',
        status: data.status,
        priority: data.priority,
        due_date: data.dueDate ?? null,
      }
    );
    const [rows] = await pool.query('SELECT * FROM tasks WHERE id = :id', { id: result.insertId });
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    if (err?.name === 'ZodError') return res.status(400).json({ error: err.errors });
    next(err);
  }
});

// Update
router.put('/:id', authRequired, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = updateSchema.parse(req.body);

    const [rows] = await pool.query('SELECT * FROM tasks WHERE id = :id LIMIT 1', { id });
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    const t = rows[0];
    if (!canAccess(req.user, t.user_id)) return res.status(403).json({ error: 'Forbidden' });

    const patch = {
      title: data.title ?? t.title,
      description: data.description ?? t.description,
      status: data.status ?? t.status,
      priority: data.priority ?? t.priority,
      due_date: (data.dueDate === undefined) ? t.due_date : data.dueDate,
    };

    await pool.query(
      `UPDATE tasks
       SET title=:title, description=:description, status=:status, priority=:priority, due_date=:due_date
       WHERE id=:id`,
      { ...patch, id }
    );

    const [updated] = await pool.query('SELECT * FROM tasks WHERE id = :id', { id });
    res.json({ item: updated[0] });
  } catch (err) {
    if (err?.name === 'ZodError') return res.status(400).json({ error: err.errors });
    next(err);
  }
});

// Delete
router.delete('/:id', authRequired, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.query('SELECT * FROM tasks WHERE id = :id LIMIT 1', { id });
    if (!rows.length) return res.status(404).json({ error: 'Task not found' });
    const t = rows[0];
    if (!canAccess(req.user, t.user_id)) return res.status(403).json({ error: 'Forbidden' });

    await pool.query('DELETE FROM tasks WHERE id = :id', { id });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
