'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {postgresStore}=require('./storage');
test('独立 PostgreSQL 测试库持久化与版本冲突', {skip:!process.env.TEST_DATABASE_URL},async()=>{
 const postgres=require('postgres'),url=process.env.TEST_DATABASE_URL;
 const a=postgresStore(postgres(url,{max:1,prepare:false})),b=postgresStore(postgres(url,{max:1,prepare:false}));
 try{
  const existing=await a.load();
  if(existing)throw Error('测试库已有住宿数据，请使用新的独立测试数据库');
  await a.save({value:'first'});assert.equal((await b.load()).value,'first');
  await a.save({value:'second'});
  await assert.rejects(()=>b.save({value:'stale'}),e=>e.code==='STALE_STATE');
  assert.equal((await b.load()).value,'second');
 }finally{await Promise.all([a.close(),b.close()]);}
});
test('未提供数据库时可要求服务停止启动',()=>{
 const {createStore}=require('./storage');
 assert.throws(()=>createStore({REQUIRE_DATABASE:'true'}),/数据库/);
});
test('本地文件会话持久化：过期过滤、删除与权限',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{fileStore}=require('./storage');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'residence-sess-'));
 try{
  const store=fileStore(dir),now=Date.now();
  assert.deepEqual(await store.loadSessions(),[]);
  await store.saveSession({id:'abc',role:'admin',exp:now+60000});
  await store.saveSession({id:'old',role:'staff',exp:now-1});
  assert.deepEqual(await store.loadSessions(),[{id:'abc',role:'admin',exp:now+60000}]);
  await store.deleteSession('abc');
  assert.deepEqual(await store.loadSessions(),[]);
  if(process.platform!=='win32')assert.equal(fs.statSync(path.join(dir,'sessions.json')).mode&0o777,0o600);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
