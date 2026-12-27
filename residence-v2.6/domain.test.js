'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {seed,add,today,candidates,apply,segments,valid}=require('./domain');
const d=n=>add(today(),n);
const available=(s,roomId,start,end,gender)=>candidates(s,{start:d(start),end:d(end),gender}).find(r=>r.id===roomId).available;
test('日期格式及边界',()=>{
 assert.equal(valid('2026-02-30'),false);
 assert.equal(available(seed(),'a03',1,3,'男'),true);
 assert.equal(available(seed(),'a03',0,3,'男'),false);
});
test('公寓男女限制覆盖所有房间及时间',()=>{
 const s=seed();s.bookings=s.bookings.filter(b=>!['b7','b8'].includes(b.id));assert.equal(available(s,'a04',0,1,'女'),false);
 assert.equal(available(s,'b03',0,1,'女'),true);
 assert.equal(available(s,'b03',0,1,'男'),false);
});
test('超过四天离境释放，返程日恢复占用',()=>{
 const s=seed();assert.equal(available(s,'a02',2,12,'男'),true);
 assert.equal(available(s,'a02',2,13,'男'),false);
 const b={...s.bookings[1],leave:{out:d(2),back:d(6)}};
 assert.equal(segments(b).length,1);
});
test('短期申请可在释放窗口分配，返程不可被延长占用',()=>{
 let s=seed();
 s=apply(s,{type:'request',payload:{name:'测试员工',department:'测试',gender:'男',type:'short',start:d(3),end:d(6),arrival:d(3)}});
 const q=s.requests.at(-1);
 s=apply(s,{type:'approve',payload:{id:q.id,roomId:'a02'}});
 assert.throws(()=>apply(s,{type:'extend',payload:{id:s.bookings.at(-1).id,end:d(13)}}),/冲突/);
 assert.throws(()=>apply(s,{type:'leave',payload:{id:'b2',out:d(7),back:d(12)}}),/重叠|预订/);
});
test('审核时重新检查，拒绝重复分房',()=>{
 let s=seed();const q=s.requests[0];
 s=apply(s,{type:'approve',payload:{id:q.id,roomId:'a02'}});
 assert.throws(()=>apply(s,{type:'approve',payload:{id:q.id,roomId:'a04'}}),/已处理/);
});
test('停用与资源配置',()=>{
 let s=seed();
 s=apply(s,{type:'apartment',payload:{name:'公寓 C',location:'项目二'}});
 const a=s.apartments.at(-1);
 s=apply(s,{type:'room',payload:{name:'C01',apartmentId:a.id,type:'主卧'}});
 const r=s.rooms.at(-1);
 s=apply(s,{type:'block',payload:{roomId:r.id,start:d(0),end:d(2),reason:'维修'}});
 assert.equal(available(s,r.id,0,1,'男'),false);
});
test('退房保留历史窗口',()=>{
 const s=apply(seed(),{type:'checkout',payload:{id:'b2',end:d(0)}});
 assert.equal(s.bookings.find(b=>b.id==='b2').status,'closed');
});
test('长期人员可登记多次离境，删除窗口需检查临时预订',()=>{
 let s=seed();
 s=apply(s,{type:'leave',payload:{id:'b2',out:d(20),back:d(28)}});
 assert.equal(s.bookings.find(b=>b.id==='b2').leaves.length,2);
 assert.equal(available(s,'a02',21,25,'男'),true);
 s=apply(s,{type:'request',payload:{name:'测试',department:'项目',gender:'男',type:'short',start:d(21),end:d(25),arrival:d(21)}});
 s=apply(s,{type:'approve',payload:{id:s.requests.at(-1).id,roomId:'a02'}});
 assert.throws(()=>apply(s,{type:'removeLeave',payload:{id:'b2',index:1}}),/冲突/);
});
