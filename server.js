const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const path = require('path');
const {client, db, collection: col, ids, initialize, nextId} = require('./db');
const app = express();
const production = process.env.NODE_ENV === 'production';
if (production && (!process.env.SESSION_SECRET || !process.env.MONGODB_URI))
  throw Error('Set SESSION_SECRET and MONGODB_URI before deployment.');
app.use(express.json());
app.use(express.urlencoded({extended:false}));
app.use(express.static(path.join(__dirname,'public')));
const route = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
let ready;
app.use('/api',route(async (req,res,next)=>{
  ready ||= initialize().catch(err=>{ ready = null; throw err; });
  await ready;
  next();
}));
app.use('/api',session({
  store:MongoStore.create({client,dbName:db.databaseName,autoRemove:'disabled'}),
  secret:process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
  resave:false, saveUninitialized:false, proxy:production,
  cookie:{httpOnly:true,sameSite:'lax',secure:production,maxAge:8*60*60*1000}
}));
function check(ok,message,status=400) {
  if (!ok) throw Object.assign(Error(message),{status});
}
function id(value) {
  check(['number','string'].includes(typeof value) && Number.isSafeInteger(+value) && +value>0,'Invalid ID.');
  return +value;
}
function field(value) {
  check(typeof value==='string' && value.trim(),'Complete all required fields.');
  return value.trim();
}
const today = ()=>new Date().toISOString().slice(0,10);
const active = e=>e.Status.toLowerCase()==='active' && e.Start_Date<=today() && today()<=e.End_Date;
const ended = e=>['completed','ended','closed'].includes(e.Status.toLowerCase()) || e.End_Date<today();
const only = role => (req,res,next)=>req.session.user?.role===role ? next() : res.status(401).json({error:'Please sign in as '+role+'.'});
const student = only('student');
const sid = req=>req.session.user.Student_ID;
const projection = {_id:0,Password:0};
async function get(name,value) {
  const row = await col(name).findOne({[ids[name]]:id(value)},{projection});
  check(row,name+' not found.',404);
  return row;
}
const list = (name,filter={},sort={})=>col(name).find(filter,{projection,sort}).toArray();
app.get('/api/me',(req,res)=>res.json({user:req.session.user || null}));
for (const role of ['admin','student']) {
  app.post('/api/'+role+'/login',route(async(req,res)=>{
    const admin = role==='admin';
    const filter = admin ? {Email:field(req.body.email).toLowerCase()} : {Student_ID:id(req.body.Student_ID)};
    const row = await col(admin?'Admin':'Student').findOne(filter,{projection:{_id:0}});
    check(row && typeof req.body.password==='string' && await bcrypt.compare(req.body.password,row.Password),'Invalid login details.',401);
    delete row.Password;
    await new Promise((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));
    req.session.user = {...row,role};
    res.json({user:req.session.user});
  }));
}
app.post('/api/logout',(req,res,next)=>req.session.destroy(err=>err?next(err):res.json({ok:true})));

function join(name,key=ids[name],as=name,localField=key) {
  return [{$lookup:{from:name,localField,foreignField:key,as}},{$unwind:'$'+as}];
}
function candidates(filter,admin=false) {
  return col('Candidate').aggregate([
    {$match:filter}, ...join('Student'), ...join('Election_Position'), ...join('Election'),
    {$project:{_id:0,Candidate_ID:1,Election_ID:1,Position_ID:1,Manifesto:1,
      Name:'$Student.Name',Branch:'$Student.Branch',Year:'$Student.Year',Position_Name:'$Election_Position.Position_Name',
      ...(admin?{Student_ID:1,Election_Name:'$Election.Election_Name'}:{})}},
    {$sort:{Election_ID:1,Position_ID:1,Name:1}}
  ]).toArray();
}
app.get('/api/elections',route(async(req,res)=>res.json(await list('Election',{},{Start_Date:-1}))));
app.get('/api/elections/:id',route(async(req,res)=>{
  const e = await get('Election',req.params.id);
  const positions = await col('Candidate').distinct('Position_ID',{Election_ID:e.Election_ID});
  res.json({...e,positions:await list('Election_Position',{Position_ID:{$in:positions}})});
}));
app.get('/api/elections/:id/candidates',route(async(req,res)=>res.json(await candidates({Election_ID:id(req.params.id)}))));
app.get('/api/students/:id',student,route(async(req,res)=>{
  check(sid(req)===id(req.params.id),'Access denied.',403);
  res.json(await get('Student',sid(req)));
}));
function profile(b) {
  return {Email:field(b.Email).toLowerCase(),Branch:field(b.Branch),Year:id(b.Year),Phone:String(b.Phone||'')};
}
app.put('/api/student/profile',student,route(async(req,res)=>{
  const changes = profile(req.body);
  await col('Student').updateOne({Student_ID:sid(req)},{$set:changes});
  res.json({user:Object.assign(req.session.user,changes)});
}));
const verified = async (Student_ID,Election_ID)=>!!await col('Voter_Verification').findOne({Student_ID,Election_ID,Verification_Status:'Verified'});
app.get('/api/verification-status/:electionId',student,route(async(req,res)=>{
  res.json({verified:await verified(sid(req),id(req.params.electionId))});
}));
app.post('/api/votes',student,route(async(req,res)=>{
  const Student_ID=sid(req), Election_ID=id(req.body.Election_ID), Candidate_ID=id(req.body.Candidate_ID);
  check(active(await get('Election',Election_ID)),'This election is not active.');
  check(await verified(Student_ID,Election_ID),'You are not verified for this election.',403);
  check((await get('Candidate',Candidate_ID)).Election_ID===Election_ID,'Candidate not found for this election.',404);
  try {
    await col('Vote').insertOne({Vote_ID:await nextId('Vote'),Student_ID,Election_ID,Candidate_ID,Vote_Time:new Date()});
  } catch(err) {
    check(err.code!==11000,'You have already voted in this election.',409);
    throw err;
  }
  res.status(201).json({message:'Your vote has been recorded successfully.'});
}));
app.post('/api/complaints',student,route(async(req,res)=>{
  const {Election_ID}=await get('Election',req.body.Election_ID);
  await col('Complaint').insertOne({Complaint_ID:await nextId('Complaint'),Student_ID:sid(req),Election_ID,
    Description:field(req.body.Description),Created_At:new Date(),Status:'Pending'});
  res.status(201).json({message:'Complaint submitted.'});
}));
function related(name,filter={}) {
  return col(name).aggregate([{$match:filter},...join('Student'),...join('Election'),
    {$set:{Name:'$Student.Name',Election_Name:'$Election.Election_Name'}},{$unset:['_id','Student','Election']},
    {$sort:name==='Complaint'?{Created_At:-1}:{Election_ID:1,Name:1}}]).toArray();
}
app.get('/api/complaints/student/:studentId',student,route(async(req,res)=>{
  check(sid(req)===id(req.params.studentId),'Access denied.',403);
  res.json(await related('Complaint',{Student_ID:sid(req)}));
}));

async function results(Election_ID,save) {
  check(ended(await get('Election',Election_ID)),'Results will be available after the election ends.',save?400:403);
  const counts=await col('Vote').aggregate([{$match:{Election_ID}},{$group:{_id:'$Candidate_ID',n:{$sum:1}}}]).toArray();
  const votes=new Map(counts.map(x=>[x._id,x.n]));
  const rows=await candidates({Election_ID});
  const output=[];
  for (const {Candidate_ID,Position_ID,Name,Position_Name} of rows) {
    const key={Election_ID,Position_ID,Candidate_ID};
    const Vote_Count=votes.get(Candidate_ID)||0;
    if (save) await col('Election_Result').updateOne(key,{$set:{Vote_Count},$setOnInsert:{Result_ID:await nextId('Election_Result')}},{upsert:true});
    output.push({Candidate_ID,Position_ID,Candidate_Name:Name,Position_Name,Vote_Count});
  }
  return output.sort((a,b)=>a.Position_ID-b.Position_ID || b.Vote_Count-a.Vote_Count);
}
app.get('/api/results/:electionId',route(async(req,res)=>res.json(await results(id(req.params.electionId),false))));
app.use('/api/admin',only('admin'));
app.post('/api/admin/results/:electionId/generate',route(async(req,res)=>{
  res.json({message:'Results generated.',results:await results(id(req.params.electionId),true)});
}));
app.get('/api/admin/summary',route(async(req,res)=>{
  const [students,elections,candidates,votes,complaints]=await Promise.all([
    col('Student').countDocuments(), col('Election').countDocuments({Status:/^active$/i,Start_Date:{$lte:today()},End_Date:{$gte:today()}}),
    col('Candidate').countDocuments(),col('Vote').countDocuments(),col('Complaint').countDocuments({Status:'Pending'})
  ]);
  res.json({students,elections,candidates,votes,complaints});
}));
function date(value) {
  check(typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0,10)===value,'Enter a valid date.');
  return value;
}
const resources = {
  students:{
    name:'Student', sort:{Name:1}, references:['Candidate','Vote','Complaint','Voter_Verification'],
    async data(b,create) {
      const row={...profile(b),Name:field(b.Name)};
      if (create) row.Student_ID=id(b.Student_ID);
      if (create || b.Password) {
        field(b.Password);
        row.Password=await bcrypt.hash(b.Password,10);
      }
      return row;
    }
  },
  elections:{
    name:'Election',sort:{Start_Date:-1},references:['Candidate','Vote','Complaint','Voter_Verification','Election_Result'],
    data(b) {
      const Start_Date=date(b.Start_Date), End_Date=date(b.End_Date);
      check(Start_Date<=End_Date,'Enter valid election dates.');
      return {Election_Name:field(b.Election_Name),Start_Date,End_Date,Status:field(b.Status||'Upcoming')};
    }
  },
  positions:{
    name:'Election_Position',references:['Candidate','Election_Result'],
    data:b=>({Position_Name:field(b.Position_Name),Max_Winners:id(b.Max_Winners)})
  },
  candidates:{
    name:'Candidate',references:['Vote','Election_Result'],
    async data(b) {
      const {Student_ID}=await get('Student',b.Student_ID);
      const {Election_ID}=await get('Election',b.Election_ID);
      const {Position_ID}=await get('Election_Position',b.Position_ID);
      return {Student_ID,Election_ID,Position_ID,Manifesto:String(b.Manifesto||'')};
    }
  }
};
for (const [slug,{name,sort,references,data}] of Object.entries(resources)) {
  const url='/api/admin/'+slug, key=ids[name], c=col(name);
  app.get(url,route(async(req,res)=>res.json(name==='Candidate'?await candidates({},true):await list(name,{},sort))));
  app.post(url,route(async(req,res)=>{
    const row=await data(req.body,true);
    row[key] ??= await nextId(name);
    await c.insertOne(row);
    res.status(201).json({message:'Record created.'});
  }));
  app.put(url+'/:id',route(async(req,res)=>{
    const filter={[key]:id(req.params.id)};
    const changes=await data(req.body,false);
    if (name==='Candidate' && await col('Vote').findOne(filter)) {
      const old=await get(name,req.params.id);
      check(['Student_ID','Position_ID','Election_ID'].every(k=>old[k]===changes[k]),'Candidate already has votes.',409);
    }
    check((await c.updateOne(filter,{$set:changes})).matchedCount,'Record not found.',404);
    res.json({message:'Record updated.'});
  }));
  app.delete(url+'/:id',route(async(req,res)=>{
    const filter={[key]:id(req.params.id)};
    for (const other of references)
      check(!await col(other).findOne(filter),'This record is in use and cannot be deleted.',409);
    check((await c.deleteOne(filter)).deletedCount,'Record not found.',404);
    res.json({message:'Record deleted.'});
  }));
}
app.get('/api/admin/verification',route(async(req,res)=>res.json(await related('Voter_Verification'))));
function verification(Verification_Status) {
  check(['Verified','Unverified'].includes(Verification_Status),'Invalid verification status.');
  return {Verification_Status,Verified_At:Verification_Status==='Verified'?new Date():null};
}
app.post('/api/admin/verification',route(async(req,res)=>{
  const {Student_ID}=await get('Student',req.body.Student_ID);
  const {Election_ID}=await get('Election',req.body.Election_ID);
  await col('Voter_Verification').updateOne({Student_ID,Election_ID},{$set:verification(req.body.Verification_Status),
    $setOnInsert:{Verification_ID:await nextId('Voter_Verification')}},{upsert:true});
  res.status(201).json({message:'Voter verification saved.'});
}));
app.put('/api/admin/verification/:id',route(async(req,res)=>{
  const result=await col('Voter_Verification').updateOne({Verification_ID:id(req.params.id)},{$set:verification(req.body.Verification_Status)});
  check(result.matchedCount,'Verification not found.',404);
  res.json({message:'Verification updated.'});
}));
app.get('/api/admin/votes',route(async(req,res)=>{
  res.json(await col('Vote').aggregate([...join('Student'),...join('Candidate'),...join('Election'),
    ...join('Student','Student_ID','Nominee','Candidate.Student_ID'),
    {$project:{_id:0,Vote_ID:1,Student_ID:1,Candidate_ID:1,Election_ID:1,Vote_Time:1,
      Student_Name:'$Student.Name',Candidate_Name:'$Nominee.Name',Election_Name:'$Election.Election_Name'}},
    {$sort:{Vote_Time:-1}}]).toArray());
}));
app.get('/api/admin/complaints',route(async(req,res)=>{
  const rows=await related('Complaint');
  res.json(rows.map(({Name,...row})=>({...row,Student_Name:Name})));
}));
app.put('/api/admin/complaints/:id',route(async(req,res)=>{
  const {Status}=req.body;
  check(['Pending','Resolved'].includes(Status),'Invalid status.');
  const result=await col('Complaint').updateOne({Complaint_ID:id(req.params.id)},{$set:{Status}});
  check(result.matchedCount,'Complaint not found.',404);
  res.json({message:'Complaint status updated.'});
}));
app.use('/api',(err,req,res,next)=>{
  if (err.code===11000) return res.status(409).json({error:'A record with these details already exists.'});
  if (err.status>=400 && err.status<500) return res.status(err.status).json({error:err.message});
  console.error(err.name,err.code);
  if (err.name==='MongoServerSelectionError' || err.name==='MongoNetworkError')
    return res.status(503).json({error:'The database is temporarily unavailable. Please try again shortly.'});
  res.status(500).json({error:'Database request failed. Check MongoDB configuration.'});
});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
module.exports=app;
if (require.main===module) {
  const port=process.env.PORT||5000;
  ready=initialize();
  ready.then(()=>app.listen(port,()=>console.log('Voting portal running on port '+port)))
    .catch(async err=>{console.error('MongoDB startup failed:',err.name,err.code);await client.close();process.exitCode=1;});
}
