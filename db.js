require('dotenv').config();
const { MongoClient } = require('mongodb');
const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/VotingDB', {
  serverSelectionTimeoutMS: 8000, maxPoolSize: 10
});
const db = client.db(process.env.DB_NAME || undefined);
const collection = name => db.collection(name);
const ids = {
  Student:'Student_ID', Admin:'Admin_ID', Election:'Election_ID', Election_Position:'Position_ID',
  Candidate:'Candidate_ID', Vote:'Vote_ID', Complaint:'Complaint_ID',
  Voter_Verification:'Verification_ID', Election_Result:'Result_ID'
};
async function initialize() {
  await client.connect();
  // Await session expiry setup so connection failures follow the API retry path.
  await collection('sessions').createIndex({expires:1},{expireAfterSeconds:0});
  await Promise.all(Object.entries(ids).map(async ([name,key]) => {
    const c = collection(name);
    await c.createIndex({[key]:1}, {unique:true});
    if (['Student','Admin'].includes(name)) await c.createIndex({Email:1},{unique:true});
    if (['Vote','Voter_Verification'].includes(name))
      await c.createIndex({Student_ID:1,Election_ID:1},{unique:true});
    if (name === 'Election_Result')
      await c.createIndex({Election_ID:1,Position_ID:1,Candidate_ID:1},{unique:true});
    const last = await c.findOne({}, {sort:{[key]:-1},projection:{[key]:1}});
    await collection('Counters').updateOne({_id:name},{$max:{value:last?.[key] || 0}},{upsert:true});
  }));
}
async function nextId(name) {
  const counter = await collection('Counters').findOneAndUpdate({_id:name},{$inc:{value:1}},{returnDocument:'after'});
  return counter.value;
}
module.exports = { client, db, collection, initialize, nextId, ids };
