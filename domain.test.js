'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {seed,add,today,candidates,apply,segments,valid}=require('./domain');
const d=n=>add(today(),n);
function base(){
 return {
  seedVersion:2,
  apartments:[{id:'a',name:'测试公寓A'},{id:'b',name:'测试公寓B'}],
  rooms:[['a01','a','主卧'],['a02','a','次卧'],['a03','a','次卧'],['a04','a','次卧'],['b01','b','主卧'],['b02','b','次卧'],['b03','b','次卧']].map(([id,apartmentId,type])=>({id,apartmentId,name:id.toUpperCase(),type,capacity:1,active:true})),
  bookings:[
   {id:'m1',name:'住客甲',department:'项目组',gender:'男',roomId:'a01',type:'long',start:d(-30),end:'',status:'checked',requestId:'r0'},
   {id:'m2',name:'住客乙',department:'项目组',gender:'男',roomId:'a02',type:'long',start:d(-15),end:'',status:'checked',leave:{out:d(2),back:d(12)},requestId:'r0'},
   {id:'f1',name:'住客丙',department:'财务部',gender:'女',roomId:'b01',type:'short',start:d(-4),end:d(2),status:'checked',requestId:'r0'}
  ],
  requests:[],blocks:[],logs:[],contacts:[],hotels:[],violations:[],transfers:[],settings:{leadDays:2},reports:{}
 };
}
const available=(s,roomId,start,end,gender)=>candidates(s,{start:d(start),end:d(end),gender}).find(r=>r.id===roomId).available;

test('日期格式及边界',()=>{
 assert.equal(valid('2026-02-30'),false);
 const s=base();
 assert.equal(available(s,'a03',1,3,'男'),true);
 s.bookings.push({id:'t',name:'临时',gender:'男',roomId:'a03',start:d(1),end:d(3),status:'confirmed',requestId:'r'});
 assert.equal(available(s,'a03',0,3,'男'),false);
 assert.equal(available(s,'a03',3,5,'男'),true);
});
test('公寓男女限制覆盖所有房间及时间',()=>{
 const s=base();
 assert.equal(available(s,'a04',0,1,'女'),false);
 assert.equal(available(s,'b03',0,1,'女'),true);
 assert.equal(available(s,'b03',0,1,'男'),false);
});
test('超过四天离境释放，返程日恢复占用',()=>{
 const s=base();
 assert.equal(available(s,'a02',2,12,'男'),true);
 assert.equal(available(s,'a02',2,13,'男'),false);
 const b={...s.bookings[1],leave:{out:d(2),back:d(6)}};
 assert.equal(segments(b).length,1);
});
test('短期申请可在释放窗口分配，返程不可被延长占用',()=>{
 let s=base();
 s=apply(s,{type:'request',payload:{name:'测试员工',department:'测试',gender:'男',type:'short',start:d(3),end:d(6),arrival:d(3)}});
 const q=s.requests.at(-1);
 s=apply(s,{type:'approve',payload:{id:q.id,roomId:'a02'}});
 assert.throws(()=>apply(s,{type:'extend',payload:{id:s.bookings.at(-1).id,end:d(13)}}),/冲突/);
 assert.throws(()=>apply(s,{type:'leave',payload:{id:'m2',out:d(7),back:d(12)}}),/重叠|预订/);
});
test('审核时重新检查，拒绝重复分房与男女混住',()=>{
 let s=base();
 s=apply(s,{type:'request',payload:{name:'女申请人',department:'项目组',gender:'女',type:'short',start:d(3),end:d(5),arrival:d(3)}});
 let q=s.requests.at(-1);
 assert.throws(()=>apply(s,{type:'approve',payload:{id:q.id,roomId:'a03'}}),/已不可用/);
 s=apply(s,{type:'approve',payload:{id:q.id,roomId:'b02'}});
 assert.equal(s.requests.at(-1).status,'approved');
 assert.throws(()=>apply(s,{type:'approve',payload:{id:q.id,roomId:'b02'}}),/已处理/);
});
test('新增房间可设置床位，户型图可上传与移除',()=>{
 let s=base();
 s=apply(s,{type:'room',payload:{name:'C01',apartmentId:'a',type:'次卧',capacity:3}});
 const r=s.rooms.at(-1);assert.equal(r.capacity,3);
 s=apply(s,{type:'roomUpdate',payload:{id:r.id,type:'次卧',capacity:2}});
 assert.equal(s.rooms.find(x=>x.id===r.id).capacity,2);
 assert.throws(()=>apply(s,{type:'roomUpdate',payload:{id:r.id,type:'次卧',capacity:7}}),/1–6/);
 const png='data:image/png;base64,AAAA';
 s=apply(s,{type:'layout',payload:{id:'a',image:png}});
 assert.equal(s.apartments.find(a=>a.id==='a').layout,png);
 s=apply(s,{type:'layout',payload:{id:'a',image:''}});
 assert.equal(s.apartments.find(a=>a.id==='a').layout,undefined);
});
test('住房联系人默认值与编辑（备用电话、职务）',()=>{
 let s=seed();
 assert.equal(s.contacts[0].name,'吴宸铭');assert.equal(s.contacts[0].alt,'017969-1177');assert.equal(s.contacts[1].name,'Steven');
 s=apply(s,{type:'contacts',payload:{list:'吴宸铭,13612717862,017969-1177,住房管理员\nSteven,13827240338,,'}});
 assert.deepEqual(s.contacts[0],{name:'吴宸铭',phone:'13612717862',alt:'017969-1177',role:'住房管理员'});
 assert.equal(s.contacts[1].phone,'13827240338');assert.equal(s.contacts[1].role,'住房管理员');
 assert.throws(()=>apply(s,{type:'contacts',payload:{list:',13800000000'}}),/姓名/);
});
test('停用与资源配置',()=>{
 let s=base();
 s=apply(s,{type:'apartment',payload:{name:'公寓 C',location:'项目二'}});
 const a=s.apartments.at(-1);
 s=apply(s,{type:'room',payload:{name:'C01',apartmentId:a.id,type:'主卧'}});
 const r=s.rooms.at(-1);
 s=apply(s,{type:'block',payload:{roomId:r.id,start:d(0),end:d(2),reason:'维修'}});
 assert.equal(available(s,r.id,0,1,'男'),false);
});
test('退房保留历史窗口',()=>{
 const s=base();
 const next=apply(s,{type:'checkout',payload:{id:'f1',end:d(0)}});
 assert.equal(next.bookings.find(b=>b.id==='f1').status,'closed');
 assert.equal(next.bookings.find(b=>b.id==='f1').end,d(0));
});
test('长期人员可登记多次离境，删除窗口需检查临时预订',()=>{
 let s=apply(base(),{type:'leave',payload:{id:'m2',out:d(20),back:d(28)}});
 assert.equal(s.bookings.find(b=>b.id==='m2').leaves.length,2);
 assert.equal(available(s,'a02',21,25,'男'),true);
 s=apply(s,{type:'request',payload:{name:'测试',department:'项目',gender:'男',type:'short',start:d(21),end:d(25),arrival:d(21)}});
 s=apply(s,{type:'approve',payload:{id:s.requests.at(-1).id,roomId:'a02'}});
 assert.throws(()=>apply(s,{type:'removeLeave',payload:{id:'m2',index:1}}),/冲突/);
});
test('正式名单种子：9 人正式数据，旧测试人员全部清除',()=>{
 const s=seed();
 assert.equal(s.seedVersion,2);
 assert.deepEqual(s.apartments.map(a=>a.name),['Vertu 公寓1','Vertu 公寓2']);
 assert.equal(s.rooms.length,8);assert.equal(s.bookings.length,7);
 assert.deepEqual(s.requests.map(q=>q.name),['赖兰兰','明卉']);
 assert.ok(s.requests.every(q=>q.gender==='女'&&q.status==='pending'&&q.apartmentId===''));
 const wu=s.bookings.find(b=>b.name==='吴宸铭');assert.equal(wu.status,'checked');assert.equal(wu.roomId,'a01');assert.equal(wu.type,'long');
 assert.equal(s.bookings.find(b=>b.name==='黄怀兵').status,'confirmed');
 assert.equal(s.bookings.find(b=>b.name==='符英党').department,'压铸');
 const old=['陈明','林浩','王凯','李娜','周敏','赵宇','许静','苏悦','刘洋','周晨','林雨'];
 assert.ok(![...s.bookings,...s.requests].some(x=>old.includes(x.name)));
 assert.equal(s.hotels.length,0);assert.equal(s.violations.length,0);
});
test('酒店住宿：分配酒店、调入公寓与酒店退宿',()=>{
 let s=base();
 s=apply(s,{type:'request',payload:{name:'酒店客',department:'检测部',gender:'女',type:'short',start:d(-1),end:d(5),arrival:d(-1)}});
 const q=s.requests.at(-1);
 s=apply(s,{type:'approve',payload:{id:q.id,hotel:true,reason:'公寓不可男女混住'}});
 assert.equal(s.requests.at(-1).status,'approved');
 const h=s.hotels[0];assert.equal(h.status,'staying');assert.equal(h.name,'酒店客');assert.equal(h.checkIn,today());
 assert.throws(()=>apply(s,{type:'hotelMove',payload:{id:h.id,roomId:'a03',end:d(5)}}),/不可用/);
 s=apply(s,{type:'hotelMove',payload:{id:h.id,roomId:'b02',end:d(5)}});
 assert.equal(s.hotels[0].status,'moved');
 const moved=s.bookings.at(-1);assert.equal(moved.name,'酒店客');assert.equal(moved.roomId,'b02');assert.equal(moved.status,'checked');assert.equal(moved.requestId,q.id);
});
test('酒店退宿：记录退宿日期并保留原因',()=>{
 let s=base();
 s=apply(s,{type:'request',payload:{name:'退宿客',department:'生产部',gender:'男',type:'short',start:d(0),end:d(4),arrival:d(0)}});
 const q=s.requests.at(-1);
 s=apply(s,{type:'approve',payload:{id:q.id,hotel:true}});
 const h=s.hotels[0];
 s=apply(s,{type:'hotelCheckout',payload:{id:h.id,date:today()}});
 assert.equal(s.hotels[0].status,'checkedout');assert.equal(s.hotels[0].checkoutDate,today());
});
test('直接登记入住（无申请）与同人多次违规触发 HR 联动',()=>{
 let s=base();
 s=apply(s,{type:'directStay',payload:{name:'违规甲',department:'生产部',gender:'男',type:'short',start:d(-1),end:d(2),roomId:'a03'}});
 const first=s.bookings.at(-1);assert.equal(first.source,'direct');assert.equal(first.requestId,undefined);assert.equal(first.status,'checked');
 assert.equal(s.violations.length,0,'台账由同步任务持久化');
 let list=require('./operations').violators(s).filter(p=>p.name==='违规甲');
 assert.equal(list.length,1);assert.equal(list[0].count,1);assert.equal(list[0].hrFlag,false);
 s=apply(s,{type:'directStay',payload:{name:'违规甲',department:'生产部',gender:'男',type:'short',start:d(-5),end:d(-2),roomId:'a04'}});
 list=require('./operations').violators(s).filter(p=>p.name==='违规甲');
 assert.ok(list[0].count>=2);assert.equal(list[0].hrFlag,true);
});
