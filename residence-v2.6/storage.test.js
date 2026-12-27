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
