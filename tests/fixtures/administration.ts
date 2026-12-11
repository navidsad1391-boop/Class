import { hashPasswordSalted } from '../../src/utils/hash';
import { ADMIN_PERMISSIONS } from '../../src/utils/permissions';
/** Explicit test data only. Production now starts with one creator and zero demo content. */
export function administrationFixture(db: any) {
  if (db.testFixtures) return db;
  const user = (id: number, role: string, email: string, name: string) => ({ id, role, email, name, avatar_color: '#06b6d4', salt: `fixture-${id}`, pass_hash: hashPasswordSalted(`fixture-${id}`, '123456'), permissions: role === 'admin' ? Object.keys(ADMIN_PERMISSIONS) : [], created_at: new Date().toISOString() });
  const owner = db.users.find((u:any) => u.role === 'creator' && !u.disabled);
  owner.salt = 'test-creator'; owner.pass_hash = hashPasswordSalted(owner.salt, 'test-creator-password');
  db.users.push(user(2,'operator','teacher@novara.ir','معلم آزمایشی'),user(3,'student','student@novara.ir','دانش‌آموز آزمایشی'),user(4,'admin','admin@novara.ir','ادمین آزمایشی'),user(5,'school_manager','manager@novara.ir','مدیر آزمایشی'));
  db.packages.push({ id: 2,name:'بسته آزمایشی',slug:'fixture-package',price_toman:100,max_classes:3,max_students_per_class:50,duration_months:1,features:[],active:1 });
  db.schools.push({ id:1,name:'مدرسه آزمایشی سازنده',slug:'fixture-school',owner_id:1,package_id:2,package_expires_at:null,max_classes_override:null,max_students_override:null,created_at:new Date().toISOString() },{ id:2,name:'مدرسه آزمایشی مدیر',slug:'manager-school',owner_id:5,package_id:2,package_expires_at:null,max_classes_override:null,max_students_override:null,created_at:new Date().toISOString() });
  db.testFixtures = true; return db;
}
