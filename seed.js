const {client,collection,initialize,nextId} = require('./db');
const bcrypt = require('bcryptjs');
const demo = {
  "Student": [
    {
      "Student_ID": 1001,
      "Name": "Aarav Mehta",
      "Email": "aarav.mehta@example.edu",
      "Branch": "Computer Science",
      "Year": 3,
      "Phone": "9000000101",
      "Password": "student123"
    },
    {
      "Student_ID": 1002,
      "Name": "Vikrant Krishna",
      "Email": "diya.shah@example.edu",
      "Branch": "Electronics",
      "Year": 2,
      "Phone": "9000000102",
      "Password": "student123"
    },
    {
      "Student_ID": 1003,
      "Name": "Kabir Rao",
      "Email": "kabir.rao@example.edu",
      "Branch": "Mechanical",
      "Year": 3,
      "Phone": "9000000103",
      "Password": "student123"
    },
    {
      "Student_ID": 1004,
      "Name": "Virat Krishna",
      "Email": "virat@8gmail.com",
      "Branch": "CSE",
      "Year": 4,
      "Phone": "7007809564",
      "Password": "123456"
    }
  ],
  "Admin": [
    {
      "Admin_ID": 1,
      "Name": "Demo Administrator",
      "Email": "admin@example.edu",
      "Password": "admin123"
    }
  ],
  "Election": [
    {
      "Election_ID": 1,
      "Election_Name": "Student Council Election",
      "Status": "Active"
    }
  ],
  "Election_Position": [
    {
      "Position_ID": 1,
      "Position_Name": "President",
      "Max_Winners": 1
    },
    {
      "Position_ID": 2,
      "Position_Name": "Secretary",
      "Max_Winners": 1
    },
    {
      "Position_ID": 3,
      "Position_Name": "Treasurer",
      "Max_Winners": 1
    }
  ],
  "Candidate": [
    {
      "Candidate_ID": 1,
      "Student_ID": 1001,
      "Election_ID": 1,
      "Position_ID": 1,
      "Manifesto": "More inclusive campus events and clear student updates."
    },
    {
      "Candidate_ID": 2,
      "Student_ID": 1002,
      "Election_ID": 1,
      "Position_ID": 1,
      "Manifesto": "A stronger student voice and practical campus improvements."
    },
    {
      "Candidate_ID": 3,
      "Student_ID": 1003,
      "Election_ID": 1,
      "Position_ID": 2,
      "Manifesto": "Reliable communication between clubs and students."
    }
  ],
  "Voter_Verification": [
    {
      "Verification_ID": 1,
      "Student_ID": 1001,
      "Election_ID": 1,
      "Verification_Status": "Verified",
      "Verified_At": null
    },
    {
      "Verification_ID": 2,
      "Student_ID": 1002,
      "Election_ID": 1,
      "Verification_Status": "Verified",
      "Verified_At": null
    },
    {
      "Verification_ID": 3,
      "Student_ID": 1003,
      "Election_ID": 1,
      "Verification_Status": "Unverified"
    }
  ]
};
async function seed() {
  await initialize();
  if (process.argv.includes('--admin')) {
    const {ADMIN_EMAIL,ADMIN_PASSWORD}=process.env;
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw Error('Set ADMIN_EMAIL and ADMIN_PASSWORD.');
    await collection('Admin').insertOne({Admin_ID:await nextId('Admin'),Name:'Administrator',
      Email:ADMIN_EMAIL.trim().toLowerCase(),Password:await bcrypt.hash(ADMIN_PASSWORD,12)});
    return;
  }
  if (process.env.NODE_ENV==='production') throw Error('Use --admin in production.');
  for (const name of [...Object.keys(demo),'Vote','Complaint','Election_Result'])
    if (await collection(name).findOne({})) throw Error('Demo requires an empty database.');
  const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  Object.assign(demo.Election[0],{Start_Date:day(-1),End_Date:day(7)});
  for (const row of demo.Voter_Verification) if (row.Verification_Status==='Verified') row.Verified_At=new Date();
  for (const row of [...demo.Student,...demo.Admin]) row.Password=await bcrypt.hash(row.Password,10);
  for (const [name,rows] of Object.entries(demo)) await collection(name).insertMany(rows);
  await initialize();
}
seed().then(()=>console.log('Setup complete.')).catch(err=>{console.error(err.message);process.exitCode=1;}).finally(()=>client.close());
