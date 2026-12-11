import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';

test('server upgrade removes known demo labels while preserving real content and ownership',async()=>{
 const directory=mkdtempSync(path.join(os.tmpdir(),'novara-migration-'));
 process.env.NOVARA_DATA_DIR=directory;process.env.NOVARA_CREATOR_PASSWORD='migration-test-password';
 const {db,initDatabase}=await import('../server/db.ts');
 try{
  initDatabase();
  const teacher=Number(db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES ('استاد سارا احمدی','teacher@novara.ir',?,'operator')").run(bcrypt.hashSync('123456',10)).lastInsertRowid);
  db.prepare("INSERT INTO rooms (slug,title,owner_id) VALUES ('cyber-security','کلاس نمایشی',?)").run(teacher);
  db.prepare("INSERT INTO rooms (slug,title,owner_id) VALUES ('real-room','کلاس واقعی',?)").run(teacher);
  const group=Number(db.prepare("INSERT INTO social_groups (name,created_by) VALUES ('گروه واقعی',?)").run(teacher).lastInsertRowid);
  db.prepare("INSERT INTO social_posts (group_id,author_id,author_name,content) VALUES (?,?,'استاد سارا احمدی','محتوای واقعی حفظ شود')").run(group,teacher);
  db.prepare("DELETE FROM app_meta WHERE key='production-v2'").run();
  initDatabase();
  assert.equal(db.prepare("SELECT id FROM rooms WHERE slug='cyber-security'").get(),undefined);
  assert(db.prepare("SELECT id FROM rooms WHERE slug='real-room'").get());
  const post=db.prepare('SELECT * FROM social_posts').get()!;
  assert.equal(post.author_name,'');assert.equal(post.content,'محتوای واقعی حفظ شود');
  assert.equal(db.prepare('SELECT disabled FROM users WHERE id=?').get(teacher)!.disabled,1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='creator' AND disabled=0").get()!.count,1);
 }finally{db.close();rmSync(directory,{recursive:true,force:true});}
});
