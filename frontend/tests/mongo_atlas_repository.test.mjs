import test from 'node:test';
import assert from 'node:assert/strict';
import { createAtlasRepository } from '../lib/server/mongo_atlas_repository.mjs';
import { InMemoryMongoRepository, CloudConfigUnavailableError } from '../lib/server/mongodb_backend.mjs';

function harness() {
  const tables=new Map(), events=[];
  const match=(d,q)=>Object.entries(q).every(([k,v])=>d[k]===v);
  const db={command:async()=>({ok:1}), collection(name){
    let rows=tables.get(name); if(!rows){rows=[];tables.set(name,rows);}
    return {
      createIndexes:async specs=>events.push(['indexes',name,specs.length]),
      findOne:async q=>rows.find(d=>match(d,q))||null,
      findOneAndUpdate:async(q,u,options)=>{let row=rows.find(d=>match(d,q));if(!row&&options.upsert){row={...q,...u.$setOnInsert};rows.push(row);}Object.assign(row,u.$set);return {...row};},
      insertOne:async row=>{rows.push({...row});return {insertedId:row.id||1};},
      updateOne:async(q,u,opts)=>{let row=rows.find(d=>match(d,q));if(!row&&opts?.upsert){row={...q,...u.$setOnInsert};rows.push(row);Object.assign(row,u.$set);return {matchedCount:0,upsertedId:1};}if(!row)return {matchedCount:0};Object.assign(row,u.$set);return {matchedCount:1};},
      deleteOne:async q=>{const i=rows.findIndex(d=>match(d,q));if(i<0)return {deletedCount:0};rows.splice(i,1);return {deletedCount:1};},
      find:()=>({limit:()=>({toArray:async()=>rows.map(x=>({...x}))})})
    };
  }};
  const repo=createAtlasRepository('mongodb://example.invalid','testatlas',InMemoryMongoRepository,CloudConfigUnavailableError,()=>({db:()=>db,close:async()=>events.push(['close'])}));
  return {repo,tables,events};
}

test('direct Mongo adapter preserves existing snake-case schema and optimistic settings versions', async()=>{
  const {repo,tables,events}=harness(),a='a'.repeat(64),b='b'.repeat(64);
  assert.equal((await repo.getStudentSettings(a)).exists,false);
  const first=await repo.patchStudentSettings(a,{nickname:'Shiv',theme:'dark',studentId:'do-not-store',password:'do-not-store'});
  assert.equal(first.settings.settingsVersion,1);
  const updated=await repo.patchStudentSettings(a,{baseVersion:1,attendanceTarget:80});
  assert.equal(updated.settings.settingsVersion,2);
  assert.equal(updated.settings.nickname,'Shiv');
  assert.equal((await repo.patchStudentSettings(a,{baseVersion:1,theme:'light'})).conflict,true);
  assert.equal((await repo.getStudentSettings(b)).exists,false);
  assert.equal(tables.get('student_settings')[0].settings_version,2);
  assert.equal(tables.get('student_settings')[0].studentId,undefined);
  assert.equal(tables.get('student_settings')[0].password,undefined);
  assert.equal(events.filter(e=>e[0]==='close').length,5);
});

test('feature flags and ad/notification writes preserve validation and audit records',async()=>{
  const {repo,tables}=harness();
  assert.equal((await repo.getFeatureFlags()).flags.hostel_outpass,false);
  await repo.updateFeatureFlag({key:'advertisements',enabled:true,adminId:'admin'});
  assert.equal((await repo.getFeatureFlags()).flags.advertisements,true);
  const bad=await repo.createAd({title:'bad',description:'bad',destinationUrl:'http://example.com'},'admin');
  assert.equal(bad.ok,false);
  const good=await repo.createAd({title:'Sponsor',description:'Sample',destinationUrl:'https://example.com',placement:'overview_banner'},'admin');
  assert.equal(good.ok,true);
  assert.equal(tables.get('advertisements')[0].destination_url,'https://example.com/');
  const note=await repo.createAdminNotification({title:'Test',message:'Draft only',status:'draft'},'admin');
  assert.equal(note.ok,true);
  assert.equal(tables.get('notifications')[0].target_platform,'all');
  assert.equal(tables.get('admin_audit_logs').length,3);
});

test('connection failures never leak credentials and close clients',async()=>{
  let closed=0;
  const repo=createAtlasRepository('mongodb://secret@example.invalid','testatlas',InMemoryMongoRepository,CloudConfigUnavailableError,()=>({db:()=>({command:async()=>{throw new Error('secret');}}),close:async()=>{closed++;}}));
  await assert.rejects(repo.health(),e=>e instanceof CloudConfigUnavailableError&&!e.message.includes('secret'));
  assert.equal(closed,1);
});
