import { Router, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "../db.ts";
import { requireAuth, type AuthedRequest } from "../auth.ts";
import { hasPermission } from "../../src/utils/permissions.ts";
import { validateClassAllocation as validateAllocation } from "../../src/utils/schoolCapacity.ts";

type Row = Record<string, any>;
const router = Router();
router.use(requireAuth);
function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
function integer(value: unknown, label: string) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 100000)
    fail(`${label} باید عدد صحیح بین ۱ و ۱۰۰۰۰۰ باشد.`);
  return n;
}
function identifier(value: unknown, prefix: string) {
  const s = String(
    value || `${prefix}-${crypto.randomBytes(5).toString("hex")}`,
  )
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(s))
    fail("شناسه باید ۲ تا ۶۰ حرف انگلیسی، عدد، خط تیره یا زیرخط باشد.");
  return s;
}
function school(id: unknown) {
  const row = db
    .prepare(
      `SELECT s.*, u.name AS manager_name, u.email AS manager_login FROM schools s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND s.deleted = 0`,
    )
    .get(Number(id)) as Row | undefined;
  if (!row) fail("مدرسه یافت نشد.", 404);
  return row!;
}
function access(req: AuthedRequest, row: Row, write = false) {
  if (req.user?.role === "school_manager" && row.owner_id === req.user.id)
    return;
  if (
    hasPermission(req.user, write ? "rooms_manage" : "schools_manage") ||
    (!write && hasPermission(req.user, "rooms_manage"))
  )
    return;
  fail("دسترسی به این مدرسه مجاز نیست.", 403);
}
function schoolsAdmin(req: AuthedRequest) {
  if (!hasPermission(req.user, "schools_manage"))
    fail("مجوز مدیریت مدارس ندارید.", 403);
}
function classes(schoolId: number) {
  return db
    .prepare(
      `SELECT r.id,r.id AS room_id,r.school_id,r.title,r.slug,NULL AS teacher_id,r.teacher_username,0 AS student_count,r.max_students,CASE r.status WHEN 'active' THEN 'active' ELSE 'draft' END AS status,r.created_at FROM rooms r WHERE r.school_id = ? AND r.deleted = 0 ORDER BY r.id`,
    )
    .all(schoolId) as Row[];
}
function validateClassAllocation(
  ...args: Parameters<typeof validateAllocation>
) {
  try {
    validateAllocation(...args);
  } catch (error) {
    fail((error as Error).message);
  }
}
function transaction<T>(fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function audit(req: AuthedRequest, action: string, id: number) {
  db.prepare(
    "INSERT INTO audit_log (actor_id,target_id,action) VALUES (?,?,?)",
  ).run(req.user!.id, id, action);
}

router.get("/schools", (req: AuthedRequest, res) => {
  if (
    !hasPermission(req.user, "schools_manage") &&
    !hasPermission(req.user, "rooms_manage") &&
    req.user?.role !== "school_manager"
  )
    fail("مجوز مشاهده مدارس ندارید.", 403);
  const rows = db
    .prepare(
      `SELECT s.*,u.name AS manager_name,u.email AS manager_login FROM schools s JOIN users u ON u.id=s.owner_id WHERE s.deleted=0 ${req.user?.role === "school_manager" ? "AND s.owner_id=?" : ""} ORDER BY s.id`,
    )
    .all(...(req.user?.role === "school_manager" ? [req.user.id] : []));
  res.json({ schools: rows, storage: "server" });
});
router.post("/schools", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const slug = identifier(b.slug, "school");
  const managerName = String(b.manager_name || "").trim();
  const login = String(b.manager_login || "")
    .trim()
    .toLowerCase();
  const password = String(b.manager_password || "");
  const maxClasses = integer(b.max_classes, "تعداد کلاس");
  const maxStudents = integer(b.max_students, "ظرفیت کل");
  if (!name || !managerName || login.length < 3 || password.length < 4)
    fail(
      "نام مدرسه، نام مدیر، نام کاربری حداقل ۳ و رمز حداقل ۴ کاراکتر لازم است.",
    );
  const hash = bcrypt.hashSync(password, 12);
  const result = transaction(() => {
    if (
      db.prepare("SELECT id FROM schools WHERE slug=?").get(slug) ||
      db.prepare("SELECT id FROM users WHERE lower(email)=?").get(login)
    )
      fail("شناسه مدرسه یا نام کاربری تکراری است.", 409);
    const owner = Number(
      db
        .prepare(
          "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'school_manager')",
        )
        .run(managerName, login, hash).lastInsertRowid,
    );
    const id = Number(
      db
        .prepare(
          "INSERT INTO schools (name,slug,owner_id,max_classes_override,max_students_override) VALUES (?,?,?,?,?)",
        )
        .run(name, slug, owner, maxClasses, maxStudents).lastInsertRowid,
    );
    audit(req, "school:create", id);
    return {
      school: school(id),
      manager: { id: owner, email: login, name: managerName },
    };
  });
  res.status(201).json(result);
});
router.put("/schools/:id", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  const result = transaction(() => {
    const s = school(req.params.id);
    const b = req.body || {};
    const name = String(b.name ?? s.name).trim();
    const slug = b.slug === undefined ? s.slug : identifier(b.slug, "school");
    const maxClasses =
      b.max_classes_override === undefined
        ? s.max_classes_override
        : integer(b.max_classes_override, "تعداد کلاس");
    const maxStudents =
      b.max_students_override === undefined
        ? s.max_students_override
        : integer(b.max_students_override, "ظرفیت کل");
    const active = classes(s.id).filter((c) => c.status === "active");
    if (
      active.length > maxClasses ||
      active.reduce((n, c) => n + Number(c.max_students), 0) > maxStudents
    )
      fail("سقف جدید از تعداد یا مجموع ظرفیت کلاس‌های فعال کمتر است.");
    if (!name) fail("نام مدرسه الزامی است.");
    const managerName = String(b.manager_name ?? s.manager_name).trim();
    const login = String(b.manager_login ?? s.manager_login)
      .trim()
      .toLowerCase();
    const password = String(b.manager_password || "");
    if (!managerName || login.length < 3 || (password && password.length < 4))
      fail("نام مدیر، نام کاربری و رمز معتبر وارد کنید.");
    if (
      db
        .prepare("SELECT id FROM schools WHERE slug=? AND id<>?")
        .get(slug, s.id) ||
      db
        .prepare("SELECT id FROM users WHERE lower(email)=? AND id<>?")
        .get(login, s.owner_id)
    )
      fail("شناسه یا نام کاربری تکراری است.", 409);
    const expiry =
      b.package_expires_at === undefined
        ? s.package_expires_at
        : b.package_expires_at;
    if (expiry && !Number.isFinite(Date.parse(String(expiry))))
      fail("تاریخ معتبر نیست.");
    db.prepare(
      "UPDATE schools SET name=?,slug=?,max_classes_override=?,max_students_override=?,package_expires_at=? WHERE id=?",
    ).run(name, slug, maxClasses, maxStudents, expiry || null, s.id);
    db.prepare("UPDATE users SET name=?,email=? WHERE id=?").run(
      managerName,
      login,
      s.owner_id,
    );
    if (password)
      db.prepare("UPDATE users SET password_hash=?,disabled=0 WHERE id=?").run(
        bcrypt.hashSync(password, 12),
        s.owner_id,
      );
    db.prepare("UPDATE rooms SET school_name=? WHERE school_id=?").run(
      name,
      s.id,
    );
    audit(req, password ? "school:update-password" : "school:update", s.id);
    return school(s.id);
  });
  res.json({ school: result });
});
router.delete("/schools/:id", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  transaction(() => {
    const s = school(req.params.id);
    db.prepare(
      "UPDATE rooms SET status='archived',deleted=1 WHERE school_id=?",
    ).run(s.id);
    db.prepare("UPDATE schools SET deleted=1 WHERE id=?").run(s.id);
    audit(req, "school:archive", s.id);
  });
  res.json({ ok: true });
});
router.get("/admin/schools", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  res.json({
    schools: db.prepare("SELECT * FROM schools WHERE deleted=0").all(),
  });
});
router.put("/admin/schools/:id/:action", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  const result = transaction(() => {
    const s = school(req.params.id);
    const b = req.body || {};
    if (req.params.action === "package") {
      const pkg =
        b.package_id == null
          ? null
          : db
              .prepare("SELECT * FROM school_packages WHERE id=? AND active=1")
              .get(Number(b.package_id));
      if (b.package_id != null && !pkg) fail("بسته یافت نشد.", 404);
      // Assigning display metadata must never silently expand a school's manually allocated quotas.
      db.prepare("UPDATE schools SET package_id=? WHERE id=?").run(
        pkg?.id ?? null,
        s.id,
      );
    } else if (req.params.action === "limit") {
      const pkg = s.package_id
        ? db
            .prepare("SELECT * FROM school_packages WHERE id=?")
            .get(s.package_id)
        : null;
      const c = integer(
        b.max_classes_override ?? pkg?.max_classes,
        "تعداد کلاس",
      );
      const n = integer(
        b.max_students_override ?? pkg?.max_students_per_class,
        "ظرفیت کل",
      );
      const active = classes(s.id).filter((c) => c.status === "active");
      if (
        active.length > c ||
        active.reduce((n, c) => n + Number(c.max_students), 0) > n
      )
        fail("سقف جدید کمتر از ظرفیت کلاس‌های موجود است.");
      db.prepare(
        "UPDATE schools SET max_classes_override=?,max_students_override=? WHERE id=?",
      ).run(c, n, s.id);
    } else fail("مسیر یافت نشد.", 404);
    audit(req, `school:${req.params.action}`, s.id);
    return school(s.id);
  });
  res.json({ school: result });
});
router.get("/school-classes", (req: AuthedRequest, res) => {
  if (req.query.school_id) {
    const s = school(req.query.school_id);
    access(req, s);
    res.json({ classes: classes(s.id) });
    return;
  }
  if (
    !hasPermission(req.user, "rooms_manage") &&
    !hasPermission(req.user, "schools_manage") &&
    req.user?.role !== "school_manager"
  )
    fail("مجوز ندارید.", 403);
  const schools = db
    .prepare(
      `SELECT id FROM schools WHERE deleted=0 ${req.user?.role === "school_manager" ? "AND owner_id=?" : ""}`,
    )
    .all(...(req.user?.role === "school_manager" ? [req.user.id] : []));
  res.json({ classes: schools.flatMap((s) => classes(Number(s.id))) });
});
router.post("/school-classes", (req: AuthedRequest, res) => {
  const result = transaction(() => {
    const b = req.body || {};
    const s = school(b.school_id);
    access(req, s, true);
    const title = String(b.title || "").trim();
    const slug = identifier(b.slug, "class");
    const username = String(b.teacher_username || "")
      .trim()
      .toLowerCase();
    const password = String(b.teacher_password || "");
    const capacity = integer(b.max_students, "ظرفیت کلاس");
    if (!title || username.length < 3 || password.length < 4)
      fail("عنوان، نام کاربری معلم حداقل ۳ و رمز حداقل ۴ کاراکتر لازم است.");
    if (s.package_expires_at && Date.parse(s.package_expires_at) < Date.now())
      fail("اعتبار مدرسه پایان یافته است.");
    validateClassAllocation(
      { classes: s.max_classes_override, students: s.max_students_override },
      classes(s.id) as any,
      s.id,
      capacity,
    );
    if (db.prepare("SELECT id FROM rooms WHERE slug=?").get(slug))
      fail("شناسه کلاس تکراری است.", 409);
    const id = Number(
      db
        .prepare(
          `INSERT INTO rooms (slug,title,owner_id,school_id,school_name,teacher_name,teacher_username,teacher_password_hash,max_students) VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          slug,
          title,
          s.owner_id,
          s.id,
          s.name,
          String(b.teacher_name || username).trim(),
          username,
          bcrypt.hashSync(password, 12),
          capacity,
        ).lastInsertRowid,
    );
    audit(req, "school-class:create", id);
    return classes(s.id).find((c) => c.id === id);
  });
  res.status(201).json({ class: result, sharePath: `/c/${result!.slug}` });
});
router.put("/school-classes/:id", (req: AuthedRequest, res) => {
  const result = transaction(() => {
    const r = db
      .prepare(
        "SELECT * FROM rooms WHERE id=? AND school_id IS NOT NULL AND deleted=0",
      )
      .get(Number(req.params.id)) as Row | undefined;
    if (!r) fail("کلاس یافت نشد.", 404);
    const s = school(r!.school_id);
    access(req, s, true);
    const b = req.body || {};
    const capacity =
      b.max_students === undefined
        ? r!.max_students
        : integer(b.max_students, "ظرفیت کلاس");
    const title = String(b.title ?? r!.title).trim();
    const slug = b.slug === undefined ? r!.slug : identifier(b.slug, "class");
    const status =
      b.status === undefined
        ? r!.status
        : b.status === "active"
          ? "active"
          : ["draft", "expired"].includes(b.status)
            ? "archived"
            : "";
    if (!title || !status) fail("عنوان یا وضعیت معتبر نیست.");
    validateClassAllocation(
      { classes: s.max_classes_override, students: s.max_students_override },
      classes(s.id) as any,
      s.id,
      capacity,
      r!.id,
      status === "active",
    );
    if (
      db.prepare("SELECT id FROM rooms WHERE slug=? AND id<>?").get(slug, r!.id)
    )
      fail("شناسه تکراری است.", 409);
    if (b.teacher_username !== undefined || b.teacher_password !== undefined) {
      const username = String(b.teacher_username || "")
        .trim()
        .toLowerCase();
      const password = String(b.teacher_password || "");
      if (username.length < 3 || password.length < 4)
        fail("نام کاربری حداقل ۳ و رمز معلم حداقل ۴ کاراکتر باشد.");
      db.prepare(
        "UPDATE rooms SET teacher_username=?,teacher_name=?,teacher_password_hash=? WHERE id=?",
      ).run(
        username,
        String(b.teacher_name || username),
        bcrypt.hashSync(password, 12),
        r!.id,
      );
    }
    db.prepare(
      "UPDATE rooms SET title=?,slug=?,max_students=?,status=? WHERE id=?",
    ).run(title, slug, capacity, status, r!.id);
    audit(req, "school-class:update", r!.id);
    return classes(s.id).find((c) => c.id === r!.id);
  });
  res.json({ class: result });
});
router.delete("/school-classes/:id", (req: AuthedRequest, res) => {
  transaction(() => {
    const r = db
      .prepare(
        "SELECT * FROM rooms WHERE id=? AND school_id IS NOT NULL AND deleted=0",
      )
      .get(Number(req.params.id)) as Row | undefined;
    if (!r) fail("کلاس یافت نشد.", 404);
    access(req, school(r!.school_id), true);
    db.prepare("UPDATE rooms SET status='archived',deleted=1 WHERE id=?").run(
      r!.id,
    );
    audit(req, "school-class:archive", r!.id);
  });
  res.json({ ok: true });
});
router.get("/users", (req: AuthedRequest, res) => {
  const privileged =
    hasPermission(req.user, "schools_manage") ||
    hasPermission(req.user, "rooms_manage");
  if (!privileged && req.user?.role !== "school_manager")
    fail("مجوز ندارید.", 403);
  const rows = privileged
    ? db.prepare("SELECT id,name,email,role FROM users WHERE disabled=0").all()
    : db
        .prepare(
          "SELECT id,name,email,role FROM users WHERE disabled=0 AND (id=? OR managed_by=?)",
        )
        .all(req.user!.id, req.user!.id);
  res.json({ users: rows });
});
router.post("/users", (req: AuthedRequest, res) => {
  const b = req.body || {};
  const role = String(b.role || "");
  if (role === "school_manager") {
    schoolsAdmin(req);
  } else if (role === "operator") {
    if (
      !hasPermission(req.user, "rooms_manage") &&
      req.user?.role !== "school_manager"
    )
      fail("مجوز ساخت معلم ندارید.", 403);
  } else fail("این مسیر فقط برای حساب مدیر مدرسه و معلم است.", 403);
  const name = String(b.name || "").trim();
  const login = String(b.email || b.login || "")
    .trim()
    .toLowerCase();
  const password = String(b.password || "");
  if (!name || login.length < 3 || password.length < 4)
    fail("نام، نام کاربری حداقل ۳ و رمز حداقل ۴ کاراکتر لازم است.");
  if (db.prepare("SELECT id FROM users WHERE lower(email)=?").get(login))
    fail("نام کاربری تکراری است.", 409);
  const id = Number(
    db
      .prepare(
        "INSERT INTO users (name,email,password_hash,role,managed_by) VALUES (?,?,?,?,?)",
      )
      .run(name, login, bcrypt.hashSync(password, 12), role, req.user!.id)
      .lastInsertRowid,
  );
  audit(req, "account:create", id);
  res.status(201).json({ user: { id, name, email: login, role } });
});
router.get("/packages", (_req, res) =>
  res.json({
    packages: db
      .prepare("SELECT * FROM school_packages ORDER BY id")
      .all()
      .map((p) => ({ ...p, features: JSON.parse(String(p.features)) })),
  }),
);
router.post("/packages", (req: AuthedRequest, res) => {
  schoolsAdmin(req);
  const b = req.body || {};
  const name = String(b.name || "").trim();
  if (!name) fail("نام بسته الزامی است.");
  const id = Number(
    db
      .prepare(
        "INSERT INTO school_packages (name,slug,price_toman,max_classes,max_students_per_class,duration_months,features) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        name,
        identifier(b.slug, "package"),
        Number(b.price_toman) || 0,
        integer(b.max_classes, "کلاس"),
        integer(b.max_students_per_class, "دانش‌آموز"),
        integer(b.duration_months, "مدت"),
        JSON.stringify(Array.isArray(b.features) ? b.features : []),
      ).lastInsertRowid,
  );
  res
    .status(201)
    .json({
      package: db.prepare("SELECT * FROM school_packages WHERE id=?").get(id),
    });
});
router.use(
  (error: any, _req: AuthedRequest, res: Response, _next: NextFunction) => {
    console.error("School API:", error.message);
    res
      .status(error.status || 500)
      .json({
        error: error.status
          ? error.message
          : "خطا در ذخیره اطلاعات مدرسه؛ دوباره تلاش کنید.",
      });
  },
);
export default router;
