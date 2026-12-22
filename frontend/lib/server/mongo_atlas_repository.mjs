// Cloudflare Workers direct MongoDB adapter. No connection is shared across requests.
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { DEFAULT_CLOUD_SETTINGS, DEFAULT_FEATURE_FLAGS, DEFAULT_FEATURE_FLAG_CONFIGS,
  FEATURE_FLAG_KEYS, AD_PLACEMENTS, sanitizeCloudSettings, sanitizePlainText,
  resolveVersionConflict } from '../cloud_v8_core.mjs';

const uid = (prefix) => prefix + randomUUID().replace(/-/g, '').slice(0, 18);
const platform = p => p === 'android' ? 'android' : 'web';
const num = n => Math.max(0, Math.min(2147483647, Math.floor(Number(n) || 0)));
const bounds = (page, limit) => {
  const size = Math.max(1, Math.min(100, Math.floor(Number(limit) || 25)));
  return { size, skip: (Math.max(1, Math.min(10000, Math.floor(Number(page) || 1))) - 1) * size };
};
const index = (key, name, extra = {}) => ({ key, name, ...extra });
const unique = (key, name) => index(key, name, { unique: true });
const indexes = {
  users: [unique({ opaque_account_identifier: 1 }, 'uq_users_opaque'), unique({ id: 1 }, 'uq_users_id'), index({ account_status: 1, last_active_at: -1 }, 'idx_users_status_active')],
  student_settings: [unique({ user_id: 1 }, 'uq_student_settings_user_id')],
  advertisements: [unique({ id: 1 }, 'uq_advertisements_id'), index({status:1,placement:1,platform:1,priority:-1,start_at:1,end_at:1}, 'idx_ads_active_window'), index({updated_at:-1}, 'idx_ads_updated')],
  notifications: [unique({ id: 1 }, 'uq_notifications_id'), index({status:1,target_platform:1,scheduled_at:1,expires_at:1}, 'idx_notifications_active'), index({scheduled_at:-1}, 'idx_notifications_scheduled')],
  notification_reads: [unique({user_id:1,notification_id:1}, 'uq_notification_reads_user_notif'), index({user_id:1,read_at:-1}, 'idx_notification_reads_user'), index({expire_after_dt:1}, 'ttl_notification_reads', {expireAfterSeconds:90*86400})],
  devices: [unique({id:1}, 'uq_devices_id'), index({user_id:1,last_active_at:-1}, 'idx_devices_user'), index({platform:1,push_token:1}, 'idx_devices_push_token')],
  feature_flags: [unique({feature_key:1}, 'uq_feature_flags_key')],
  daily_analytics: [unique({date:1,platform:1}, 'uq_analytics_date_platform'), index({date:-1}, 'idx_analytics_date')],
  admin_audit_logs: [unique({id:1}, 'uq_audit_logs_id'), index({created_at:-1,admin_id:1}, 'idx_audit_created_admin'), index({expire_after_dt:1}, 'ttl_admin_audit_logs', {expireAfterSeconds:180*86400})],
};
// Cache successful index creation only, not live sockets or pending I/O.
const initialized = new Set();
const settingMap = { nickname:'nickname', theme:'theme', attendanceTarget:'attendance_target',
  academicSessionMode:'academic_session_mode', selectedAcademicYear:'selected_academic_year',
  selectedSemester:'selected_semester', programmePreference:'programme_preference', showCgpa:'show_cgpa',
  notificationPreferences:'notification_preferences', settingsVersion:'settings_version', updatedAt:'updated_at' };
const adMap = { id:'id', title:'title', description:'description', imageUrl:'image_url', destinationUrl:'destination_url',
  placement:'placement', platform:'platform', priority:'priority', startAt:'start_at', endAt:'end_at',
  status:'status', createdAt:'created_at', updatedAt:'updated_at' };
const notifMap = { id:'id', title:'title', message:'message', category:'category', priority:'priority',
  targetPlatform:'target_platform', scheduledAt:'scheduled_at', expiresAt:'expires_at', status:'status', createdAt:'created_at' };
const toDoc = (obj, map) => Object.fromEntries(Object.entries(map).map(([k,v])=>[v,obj[k]]).filter(([,v])=>v!==undefined));
const fromDoc = (obj, map) => Object.fromEntries(Object.entries(map).map(([k,v])=>[k,obj[v]]));
const settings = doc => sanitizeCloudSettings(fromDoc(doc, settingMap));
const projection = { _id: 0 };

class Operations {
  constructor(db, Validators, schemaKey) { this.db=db; this.Validators=Validators; this.schemaKey=schemaKey; }
  col(name) { return this.db.collection(name); }
  async writeCol(name) {
    const c=this.col(name), key=this.schemaKey+':'+name;
    if (!initialized.has(key)) {
      await c.createIndexes(indexes[name]);
      if (initialized.size >= 100) initialized.clear();
      initialized.add(key);
    }
    return c;
  }
  async health() { await this.db.command({ping:1}); return {engine:'mongodb',configured:true,connected:true}; }
  async user(opaque, allowInactive=false) {
    if(typeof opaque!=='string'||! /^[a-f0-9]{64}$/.test(opaque)) throw new Error('Invalid opaque account reference.');
    const c=await this.writeCol('users'), now=Date.now(), id='usr_'+opaque.slice(0,24);
    const query={opaque_account_identifier:opaque};
    let u;
    try { u=await c.findOneAndUpdate(query,{$set:{last_active_at:now},$setOnInsert:{id,opaque_account_identifier:opaque,created_at:now,account_status:'active'}},{upsert:true,returnDocument:'after'}); }
    catch(e) { if(e?.code!==11000)throw e; u=await c.findOne(query); }
    if(!u)throw new Error('User registry unavailable.');
    if(!allowInactive&&u.account_status!=='active')throw new Error('Account is not active.');
    return u.id;
  }
  async getFeatureFlags() {
    const flags={...DEFAULT_FEATURE_FLAGS},configs=structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS);
    for(const r of await this.col('feature_flags').find({}, {projection}).limit(FEATURE_FLAG_KEYS.length).toArray()){
      if(FEATURE_FLAG_KEYS.includes(r.feature_key)){flags[r.feature_key]=r.enabled===true;if(r.configuration&&typeof r.configuration==='object')configs[r.feature_key]=r.configuration;}
    }
    return {flags,configs,configured:true};
  }
  async updateFeatureFlag({key,enabled,configuration,adminId}){
    if(!FEATURE_FLAG_KEYS.includes(key))throw new Error('Unknown feature flag key.');
    const c=await this.writeCol('feature_flags');
    const cfg=configuration&&typeof configuration==='object'&&!Array.isArray(configuration)?configuration:DEFAULT_FEATURE_FLAG_CONFIGS[key]||{};
    await c.updateOne({feature_key:key},{$set:{feature_key:key,enabled:enabled===true,configuration:cfg,updated_at:Date.now()}},{upsert:true});
    await this.writeAuditLog({adminId,action:enabled?'ENABLE_FEATURE':'DISABLE_FEATURE',resourceType:'feature_flag',resourceId:key});
    return this.getFeatureFlags();
  }
  async getStudentSettings(opaque){
    const id=await this.user(opaque),doc=await this.col('student_settings').findOne({user_id:id});
    return {exists:!!doc,settings:doc?settings(doc):sanitizeCloudSettings(DEFAULT_CLOUD_SETTINGS)};
  }
  async patchStudentSettings(opaque,payload){
    const id=await this.user(opaque),c=await this.writeCol('student_settings');
    const q={user_id:id}; let existing=await c.findOne(q);
    if(!existing){
      const saved={...sanitizeCloudSettings(payload.resetToDefault?DEFAULT_CLOUD_SETTINGS:payload),settingsVersion:1,updatedAt:Date.now()};
      try{await c.insertOne({...q,...toDoc(saved,settingMap)});return {ok:true,settings:saved};}
      catch(e){if(e?.code!==11000)throw e;existing=await c.findOne(q);if(!existing)throw e;}
    }
    const current=settings(existing),check=resolveVersionConflict(current.settingsVersion,payload.baseVersion??payload.settingsVersion,payload.force===true);
    if(check.conflict)return {ok:false,conflict:true,serverSettings:current};
    const saved={...sanitizeCloudSettings(payload.resetToDefault?DEFAULT_CLOUD_SETTINGS:payload,payload.resetToDefault?DEFAULT_CLOUD_SETTINGS:current),settingsVersion:check.nextVersion,updatedAt:Date.now()};
    // CAS even for explicit force: never lose a concurrent database update.
    const res=await c.updateOne({...q,settings_version:existing.settings_version},{$set:toDoc(saved,settingMap)});
    if(!res.matchedCount){const latest=await c.findOne(q);return {ok:false,conflict:true,serverSettings:latest?settings(latest):current};}
    return {ok:true,settings:saved};
  }
  async deleteStudentSettings(opaque){const id=await this.user(opaque,true);return {deleted:(await this.col('student_settings').deleteOne({user_id:id})).deletedCount>0};}
  async listPublicAds({platform:p='web',placement=null,limit=5}={}){
    if(!(await this.getFeatureFlags()).flags.advertisements)return {enabled:false,ads:[]};
    const now=Date.now(),q={status:'active',start_at:{$lte:now},end_at:{$gt:now},platform:{$in:['all',platform(p)]}};
    if(AD_PLACEMENTS.includes(placement))q.placement=placement;
    const rows=await this.col('advertisements').find(q,{projection}).sort({priority:-1,updated_at:-1}).limit(Math.max(1,Math.min(10,Math.floor(Number(limit)||5)))).toArray();
    return {enabled:true,ads:rows.map(r=>fromDoc(r,adMap))};
  }
  async page(name,order,map,page,limit,field){
    const c=this.col(name),{size,skip}=bounds(page,limit);
    const rows=await c.find({}, {projection}).sort(order).skip(skip).limit(size).toArray();
    return {[field]:rows.map(r=>fromDoc(r,map)),total:await c.countDocuments({})};
  }
  listAdminAds(page,limit){return this.page('advertisements',{updated_at:-1},adMap,page,limit,'ads');}
  listAdminNotifications(page,limit){return this.page('notifications',{scheduled_at:-1},notifMap,page,limit,'notifications');}
  async saveRecord(name,map,field,method,input,adminId,id){
    const c=await this.writeCol(name), validator=new this.Validators(false);
    let existing;
    if(id){existing=await c.findOne({id});if(!existing)return {ok:false,error:'Record not found.',status:404};validator.collections[name]=[fromDoc(existing,map)];}
    const result=id?await validator[method](id,input,adminId):await validator[method](input,adminId);
    if(!result.ok)return result;
    const doc=toDoc(result[field],map);
    if(id) { const res=await c.updateOne({_id:existing._id},{$set:doc});if(!res.matchedCount)return {ok:false,error:'Record not found.',status:404}; }
    else await c.insertOne(doc);
    for(const entry of validator.collections.admin_audit_logs)await this.writeAuditLog(entry);
    return result;
  }
  createAd(input,adminId){return this.saveRecord('advertisements',adMap,'ad','createAd',input,adminId);}
  updateAd(id,input,adminId){return this.saveRecord('advertisements',adMap,'ad','updateAd',input,adminId,id);}
  createAdminNotification(input,adminId){return this.saveRecord('notifications',notifMap,'notification','createAdminNotification',input,adminId);}
  updateAdminNotification(id,input,adminId){return this.saveRecord('notifications',notifMap,'notification','updateAdminNotification',input,adminId,id);}
  async listActiveAnnouncements(p='web'){
    if(!(await this.getFeatureFlags()).flags.admin_announcements)return {enabled:false,announcements:[]};
    const now=Date.now(),q={status:{$in:['published','scheduled']},scheduled_at:{$lte:now},expires_at:{$gt:now},target_platform:{$in:['all',platform(p)]}};
    const rows=await this.col('notifications').find(q,{projection}).sort({scheduled_at:-1}).limit(100).toArray();
    return {enabled:true,announcements:rows.map(r=>fromDoc(r,notifMap))};
  }
  async listStudentNotificationsWithReads(opaque,p='web'){
    const id=await this.user(opaque),{enabled,announcements}=await this.listActiveAnnouncements(p);
    const rows=await this.col('notification_reads').find({user_id:id,notification_id:{$in:announcements.map(a=>a.id)}},{projection}).toArray(),reads=new Map(rows.map(r=>[r.notification_id,r.read_at]));
    return {enabled,notifications:announcements.map(a=>({...a,read:reads.has(a.id),readAt:reads.get(a.id)??null}))};
  }
  async markNotificationRead(opaque,notificationId){
    const id=await this.user(opaque);if(typeof notificationId!=='string'||!notificationId||notificationId.length>128)return {marked:false};
    if(!await this.col('notifications').findOne({id:notificationId}))return {marked:false};
    const c=await this.writeCol('notification_reads'),q={user_id:id,notification_id:notificationId};
    const r=await c.updateOne(q,{$setOnInsert:{...q,read_at:Date.now(),expire_after_dt:new Date()}},{upsert:true});
    return {marked:!!r.upsertedId};
  }
  async markAllNotificationsRead(opaque,p='web'){
    const {notifications}=await this.listStudentNotificationsWithReads(opaque,p),id='usr_'+opaque.slice(0,24), unread=notifications.filter(n=>!n.read);
    if(!unread.length)return {markedCount:0};
    const c=await this.writeCol('notification_reads'),now=Date.now();
    const r=await c.bulkWrite(unread.map(n=>{const q={user_id:id,notification_id:n.id};return {updateOne:{filter:q,update:{$setOnInsert:{...q,read_at:now,expire_after_dt:new Date(now)}},upsert:true}};}),{ordered:false});
    return {markedCount:r.upsertedCount};
  }
  async registerDevice(opaque,input){
    const id=await this.user(opaque),p=platform(input.platform),consent=input.pushConsent===true;
    const token=consent&&typeof input.pushToken==='string'?input.pushToken.trim().slice(0,512):'';
    const requested=typeof input.deviceId==='string'?input.deviceId.trim():'';
    const deviceId=/^[a-zA-Z0-9_-]{6,64}$/.test(requested)?requested:'dev_'+id.slice(4,16)+'_'+p;
    const c=await this.writeCol('devices');
    if(token)await c.deleteMany({platform:p,push_token:token,user_id:{$ne:id}});
    // Scope device ownership to the current account. A matching push token is required to reclaim an old device.
    await c.updateOne({id:deviceId,user_id:id},{$set:{id:deviceId,user_id:id,platform:p,app_version:sanitizePlainText(input.appVersion||'',40),push_consent:consent,push_token:token,last_active_at:Date.now()}},{upsert:true});
    return {registered:true,deviceId,platform:p,pushConsent:consent,hasToken:!!token};
  }
  async unregisterDevice(opaque,deviceId){
    const id=await this.user(opaque,true),target=typeof deviceId==='string'&&/^[a-zA-Z0-9_-]{6,64}$/.test(deviceId.trim())?deviceId.trim():'dev_'+id.slice(4,16)+'_android';
    return {removed:(await this.col('devices').deleteOne({id:target,user_id:id})).deletedCount>0,deviceId:target};
  }
  async listAndroidPushTokens(){
    // Existing FCM dispatcher accepts only consented tokens. Never return student identifiers.
    return (await this.col('devices').distinct('push_token',{platform:'android',push_consent:true,push_token:{$type:'string',$ne:''}})).filter(Boolean);
  }
  async flushAnalyticsBatch(entries){
    const rows=entries.slice(0,64).filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e.date)).map(e=>{
      const q={date:e.date,platform:platform(e.platform)};
      return {updateOne:{filter:q,update:{$setOnInsert:q,$inc:{active_user_estimate:num(e.active),advertisement_impressions:num(e.impressions),advertisement_clicks:num(e.clicks)}},upsert:true}};
    });
    if(rows.length)await (await this.writeCol('daily_analytics')).bulkWrite(rows,{ordered:false});
    return {updated:rows.length};
  }
  async writeAuditLog(entry){
    await (await this.writeCol('admin_audit_logs')).insertOne({id:uid('aud_'),admin_id:sanitizePlainText(entry.adminId,64),action:sanitizePlainText(entry.action,64),resource_type:sanitizePlainText(entry.resourceType,64),resource_id:sanitizePlainText(entry.resourceId,128),created_at:Date.now(),expire_after_dt:new Date()});
  }
  async getAdminOverview(){
    const now=Date.now();
    const [usersCount,syncedSettingsCount,activeAdsCount,registeredPushDevicesCount,rows]=await Promise.all([
      this.col('users').countDocuments({}),this.col('student_settings').countDocuments({}),
      this.col('advertisements').countDocuments({status:'active',start_at:{$lte:now},end_at:{$gt:now}}),
      this.col('devices').countDocuments({push_consent:true,push_token:{$type:'string',$ne:''}}),
      this.col('daily_analytics').find({}, {projection}).sort({date:-1}).limit(14).toArray()
    ]);
    return {configured:true,usersCount,syncedSettingsCount,activeAdsCount,registeredPushDevicesCount,analytics:rows.map(r=>({date:r.date,platform:r.platform,activeUserEstimate:r.active_user_estimate,advertisementImpressions:r.advertisement_impressions,advertisementClicks:r.advertisement_clicks}))};
  }
  async listUsersForAdmin(limit,page){
    const {size,skip}=bounds(page,limit),rows=await this.col('users').find({}, {projection}).sort({last_active_at:-1}).skip(skip).limit(size).toArray();
    return rows.map(r=>({id:r.id,opaqueIdentifierPrefix:r.opaque_account_identifier.slice(0,12)+'…',createdAt:r.created_at,lastActiveAt:r.last_active_at,accountStatus:r.account_status}));
  }
  async updateUserStatus(id,status,adminId){
    if(!['active','suspended','deleted'].includes(status))return {ok:false,error:'Invalid status.'};
    const res=await this.col('users').updateOne({id},{$set:{account_status:status}});
    if(!res.matchedCount)return {ok:false,error:'User not found.'};
    await this.writeAuditLog({adminId,action:'USER_STATUS_'+status.toUpperCase(),resourceType:'user',resourceId:id});return {ok:true};
  }
  listAdminAuditLogs(page,limit){return this.page('admin_audit_logs',{created_at:-1},{id:'id',adminId:'admin_id',action:'action',resourceType:'resource_type',resourceId:'resource_id',createdAt:'created_at'},page,limit,'logs');}
}

// Instantiate a MongoClient for each logical operation, and close it in the same
// invocation. Workers do not permit cross-request reuse of socket I/O.
export function createAtlasRepository(uri,database,Validators,UnavailableError,clientFactory=(uri,options)=>new MongoClient(uri,options)){
  if(!/^mongodb(?:\+srv)?:\/\//i.test(uri)||! /^[a-zA-Z0-9_-]{1,63}$/.test(database))throw new UnavailableError('MongoDB configuration invalid.');
  const schemaKey=database; // fixed database per deployment; no credential stored in index cache.
  return Object.fromEntries(Object.getOwnPropertyNames(Operations.prototype).filter(name=>!['constructor','col','writeCol','user','page','saveRecord'].includes(name)).map(name=>[name,async(...args)=>{
    let client;
    try{
      client=clientFactory(uri,{maxPoolSize:2,minPoolSize:0,serverSelectionTimeoutMS:4000,connectTimeoutMS:4000,socketTimeoutMS:5000,retryWrites:true});
      const db=client.db(database);
      return await new Operations(db,Validators,schemaKey)[name](...args);
    }catch(error){
      if(error instanceof UnavailableError)throw error;
      // Never return URI, host, credentials, or raw driver errors to the browser.
      throw new UnavailableError('MongoDB operation failed. Check Atlas connectivity and database permissions.');
    }finally{if(client)await client.close().catch(()=>{});}
  }]));
}
