import assert from 'node:assert/strict';
import test from 'node:test';
import { handleStaticApi, verifyLocalUserToken } from '../src/utils/staticBackend.ts';
import { ADMIN_PERMISSIONS } from '../src/utils/permissions.ts';
const store = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{ configurable:true, value:{ getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k) } });
Object.defineProperty(globalThis,'WebSocket',{ configurable:true,value:class{constructor(){throw new Error('No network in test');}} });
globalThis.fetch=async()=>{throw new Error('No network in test');};
const api=(path:string,token:string|null=null,body?:any,method=body?'POST':'GET')=>handleStaticApi<any>(path,{method,...(body?{body:JSON.stringify(body)}:{})},token);
const login=async(email='navid.sad.1391',password='test-creator-password')=>{
   await api('/api/health'); const fixture=JSON.parse(store.get('novara_static_db_v1')!);
   if (!fixture.platformFixture) { const owner=fixture.users.find((u:any)=>u.role==='creator'&&!u.disabled); owner.salt='test-creator'; owner.pass_hash=(await import('../src/utils/hash.ts')).hashPasswordSalted(owner.salt,'test-creator-password'); fixture.platformFixture=true; store.set('novara_static_db_v1',JSON.stringify(fixture)); }
   return api('/api/auth/login',null,{email,password});
 };
const db=()=>JSON.parse(store.get('novara_static_db_v1')!);

test('production starts with one creator, no demo identities/content, and opaque non-forgeable local sessions',async()=>{
 store.clear(); const creator=await login();
 assert.equal(creator.user.name,'نوید صادقی'); assert.equal(creator.user.role,'creator');
 assert.equal(db().users.length,1); for(const key of ['rooms','schools','schoolClasses','tickets','courses','tasks']) assert.equal(db()[key].length,0);
 for(const name of ['admin','teacher','student','manager','creator']) await assert.rejects(login(`${name}@novara.ir`,'123456'));
 assert.equal(verifyLocalUserToken('ncl.'+Buffer.from(JSON.stringify({kind:'user',uid:1,exp:Date.now()+99999})).toString('base64url')),null);
 assert(creator.token.startsWith('ncs.'));
});

test('only creator provisions admins; empty grants deny direct school/room/billing/monitor APIs and provisioning bypass',async()=>{
 store.clear(); const creator=await login();
 const result=await api('/api/platform/admins',creator.token,{name:'ادمین محدود',login:'limited',password:'limited-pass',permissions:[]});
 const admin=await login('limited','limited-pass'); assert.equal(result.admin.permissions.length,0);
 for(const [path,body] of [['/api/schools',{name:'forbidden'}],['/api/rooms/quick-create',{title:'forbidden'}],['/api/billing/checkout',{planId:'x'}],['/api/enterprise/branding',{max_rooms:9999}],['/api/platform/admins',{name:'bypass'}]] as const) await assert.rejects(api(path,admin.token,body));
 for(const path of ['/api/platform/monitor','/api/platform/admins','/api/overview']) await assert.rejects(api(path,admin.token));
 await assert.rejects(api('/api/users',creator.token,{name:'bypass',email:'other-creator',password:'long-pass',role:'creator'}));
 assert.equal(db().users.filter((u:any)=>u.role==='creator').length,1);
 await api(`/api/platform/admins/${result.admin.id}`,creator.token,{permissions:['monitor']},'PUT');
 assert.equal(verifyLocalUserToken(admin.token),null,'permissions update invalidates admin sessions');
 const changed=await login('limited','limited-pass'); assert.equal((await api('/api/platform/monitor',changed.token)).mode,'local');
 await assert.rejects(api('/api/schools',changed.token,{name:'still denied'}));
});

test('support tickets are private, reply does not require account access, delegated corrections are audited and revoke immediately',async()=>{
 store.clear(); const creator=await login();
 const student=await api('/api/auth/register',null,{name:'کاربر واقعی',email:'person@example.test',password:'student-pass'});
 const other=await api('/api/auth/register',null,{name:'فرد دیگر',email:'other@example.test',password:'student-pass'});
 const ticket=(await api('/api/support/tickets',student.token,{sender_name:'نام خانوادگی',message:'نیاز به اصلاح مشخصات دارم',user_id:1})).ticket;
 assert.equal(ticket.user_id,student.user.id,'client user_id must never control account identity');
 assert.equal((await api('/api/support/tickets',other.token)).tickets.length,0);
 await assert.rejects(api(`/api/support/tickets/${ticket.id}/reply`,other.token,{message:'snoop'}));
 const admin=await api('/api/platform/admins',creator.token,{name:'پاسخگو',login:'support-admin',password:'support-pass',permissions:['support_view']});
 const agent=await login('support-admin','support-pass');
 assert.equal((await api('/api/support/tickets',agent.token)).tickets.length,1);
 await api(`/api/support/tickets/${ticket.id}/reply`,agent.token,{message:'پاسخ مجاز'});
 await assert.rejects(api(`/api/support/tickets/${ticket.id}/access`,agent.token,{}));
 await api(`/api/platform/admins/${admin.admin.id}`,creator.token,{permissions:['support_view','support_access']},'PUT');
 const allowed=await login('support-admin','support-pass');
 const access=await api(`/api/support/tickets/${ticket.id}/access`,allowed.token,{});
 assert.equal(access.user.id,student.user.id);
 await api('/api/auth/me',access.token,{name:'نام اصلاح‌شده',phone:'09120000000'},'PUT');
 await assert.rejects(api('/api/auth/me',access.token,{role:'creator'},'PUT'));
 await assert.rejects(api('/api/billing/checkout',access.token,{planId:'x'}));
 assert.equal((await api('/api/auth/me',student.token)).user.name,'نام اصلاح‌شده');
 assert(db().audit.some((a:any)=>a.actor_id===admin.admin.id && a.target_id===student.user.id && a.action==='PUT /api/auth/me'));
 await api(`/api/platform/admins/${admin.admin.id}`,creator.token,{permissions:['support_view']},'PUT');
 assert.equal(verifyLocalUserToken(access.token),null);
});

test('legacy cleanup retires only known demo logins and preserves real rooms, accounts and schools',async()=>{
 store.clear(); await login(); const before=db();
 before.productionVersion=1;
 before.users.push({id:4,name:'سازنده قدیمی',role:'creator',email:'creator@novara.ir',salt:'seed_u4',pass_hash:(await import('../src/utils/hash.ts')).hashPasswordSalted('seed_u4','123456'),avatar_color:'#06b6d4'});
 // Existing creator chosen first is the real one; the other must become disabled.
 before.rooms.push({id:110,slug:'real-room',title:'کلاس واقعی',owner_id:1,salt:'real-salt',relay_key:'real',max_cameras:4,allow_guest:1,recording_enabled:1,chat_locked:0,room_type:'class',status:'active',created_at:new Date().toISOString()});
 before.users.push({id:111,name:'مدیر واقعی',email:'real-manager',role:'school_manager',salt:'real',pass_hash:'keep-verifier',avatar_color:'#06b6d4'});
 before.schools.push({id:112,name:'مدرسه واقعی',slug:'real-school',owner_id:111,package_id:null,package_expires_at:null,max_classes_override:2,max_students_override:60});
 store.set('novara_static_db_v1',JSON.stringify(before)); await api('/api/health');
 const after=db(); assert(after.rooms.some((r:any)=>r.slug==='real-room'));assert(after.schools.some((s:any)=>s.slug==='real-school'));assert.equal(after.users.find((u:any)=>u.id===111).pass_hash,'keep-verifier');
 assert.equal(after.users.filter((u:any)=>u.role==='creator'&&!u.disabled).length,1);
});
