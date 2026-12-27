'use strict';
const fs=require('node:fs'),path=require('node:path');
function fileStore(dir){
 const file=path.join(dir,'state.json'),sessionFile=path.join(dir,'sessions.json');fs.mkdirSync(dir,{recursive:true});
 const readSessions=()=>{try{const list=JSON.parse(fs.readFileSync(sessionFile,'utf8'));return Array.isArray(list)?list:[];}catch(e){return[];}};
 const writeSessions=list=>{fs.writeFileSync(sessionFile+'.tmp',JSON.stringify(list),{mode:0o600});fs.renameSync(sessionFile+'.tmp',sessionFile);try{fs.chmodSync(sessionFile,0o600);}catch(e){}};
 return {
  kind:'file',
  async load(){return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;},
  async save(s){fs.writeFileSync(file+'.tmp',JSON.stringify(s,null,2));fs.renameSync(file+'.tmp',file);},
  async loadSessions(){return readSessions().filter(x=>x.exp>Date.now());},
  async saveSession(s){writeSessions([...readSessions().filter(x=>x.id!==s.id&&x.exp>Date.now()),{id:s.id,role:s.role,exp:s.exp}]);},
  async deleteSession(id){writeSessions(readSessions().filter(x=>x.id!==id));},
  async purgeSessions(){writeSessions(readSessions().filter(x=>x.exp>Date.now()));},
  async close(){}
 };
}
function postgresStore(sql){
 let revision=null;
 return {
  kind:'postgres',
  async load(){
   await sql`create schema if not exists residence_app`;
   await sql`create table if not exists residence_app.state (id integer primary key, revision integer not null, data jsonb not null)`;
   const rows=await sql`select revision, data from residence_app.state where id = 1`;
   revision=rows.length?rows[0].revision:null;
   return rows.length?rows[0].data:null;
  },
  async save(s){
   const data=sql.json(s);
   if(revision===null){
    const rows=await sql`insert into residence_app.state (id,revision,data) values (1,1,${data}::jsonb) on conflict (id) do nothing returning revision`;
    if(!rows.length)throw Object.assign(Error('数据已更新，请刷新后重试'),{code:'STALE_STATE'});
    revision=rows[0].revision;
   }else{
    const rows=await sql`update residence_app.state set data=${data}::jsonb, revision=revision+1 where id=1 and revision=${revision} returning revision`;
    if(!rows.length)throw Object.assign(Error('数据已更新，请刷新后重试'),{code:'STALE_STATE'});
    revision=rows[0].revision;
   }
  },
  async loadSessions(){
   await sql`create schema if not exists residence_app`;
   await sql`create table if not exists residence_app.sessions (id text primary key, role text not null, expires_at bigint not null)`;
   const rows=await sql`select id, role, expires_at from residence_app.sessions where expires_at > ${Date.now()}`;
   return rows.map(r=>({id:r.id,role:r.role,exp:Number(r.expires_at)}));
  },
  async saveSession(s){await sql`insert into residence_app.sessions (id, role, expires_at) values (${s.id}, ${s.role}, ${s.exp}) on conflict (id) do update set role = excluded.role, expires_at = excluded.expires_at`;},
  async deleteSession(id){await sql`delete from residence_app.sessions where id = ${id}`;},
  async purgeSessions(){await sql`delete from residence_app.sessions where expires_at <= ${Date.now()}`;},
  async close(){await sql.end({timeout:5});}
 };
}
function createStore(env=process.env){
 if(env.DATABASE_URL){
  const postgres=require('postgres');
  return postgresStore(postgres(env.DATABASE_URL,{max:2,prepare:false,connect_timeout:15,idle_timeout:20,onnotice:()=>{}}));
 }
 if(env.REQUIRE_DATABASE==='true')throw Error('需要配置数据库，服务未启动');
 return fileStore(env.DATA_DIR||path.join(__dirname,'data'));
}
module.exports={createStore,fileStore,postgresStore};
