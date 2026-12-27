'use strict';
const fs=require('node:fs'),path=require('node:path');
function fileStore(dir){
 const file=path.join(dir,'state.json');fs.mkdirSync(dir,{recursive:true});
 return {
  kind:'file',
  async load(){return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;},
  async save(s){fs.writeFileSync(file+'.tmp',JSON.stringify(s,null,2));fs.renameSync(file+'.tmp',file);},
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
