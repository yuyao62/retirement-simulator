// Retirement simulator — private encrypted vault sync, with six-digit device pairing.
// Never send clear holdings, vault passwords, or pairing codes in a URL.
var SYNC_FILE = 'retirement-vault-cloud.json';
var MAX_BLOB = 350000;
var PAIR_TTL = 10 * 60 * 1000;
var PAIR_WINDOW = 15 * 60 * 1000;
var PAIR_MAX_FAILURES = 5;
var DEVICE_LIMIT = 20;

function hash_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(function(n) { return ('0' + ((n + 256) % 256).toString(16)).slice(-2); }).join('');
}
function equal_(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff=0; for(var i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function newToken_() { return (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase(); }
function requireSetup_(p) {
  if (!p.getProperty('SYNC_FILE_ID')) throw new Error('請先執行 setupSync。');
}
function deviceHashes_(p) {
  var raw=p.getProperty('SYNC_DEVICE_HASHES');
  var arr=raw?JSON.parse(raw):[];
  if(!Array.isArray(arr)||arr.some(function(x){return typeof x!=='string'||! /^[a-f0-9]{64}$/.test(x);})) throw new Error('裝置設定錯誤');
  return arr;
}
function authorized_(p,token) {
  if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token))return false;
  var digest=hash_(token),master=p.getProperty('SYNC_TOKEN_HASH'),ok=equal_(digest,master);
  deviceHashes_(p).forEach(function(h){if(equal_(digest,h))ok=true;});
  return ok;
}
function pairState_(p,now) {
  var raw=p.getProperty('SYNC_PAIR_STATE'),s=raw?JSON.parse(raw):{};
  if(!s||typeof s!=='object')throw new Error('配對設定錯誤');
  if(!s.windowStart||now-s.windowStart>=PAIR_WINDOW) {s.failures=0;s.windowStart=now;}
  if(s.blockedUntil&&s.blockedUntil<=now){s.blockedUntil=0;s.failures=0;s.windowStart=now;}
  return s;
}
function savePair_(p,s){p.setProperty('SYNC_PAIR_STATE',JSON.stringify(s));}
function issuePair_(p) {
  requireSetup_(p);
  var now=Date.now(),s=pairState_(p,now);
  if(s.blockedUntil>now)throw new Error('配對嘗試過多，請等待15分鐘後再試');
  if(deviceHashes_(p).length>=DEVICE_LIMIT)throw new Error('裝置數已達上限；請在 Apps Script 執行 resetSyncAccessAndPair');
  // UUID provides random bits. Reject the tiny modulo-bias tail.
  var n; do{n=parseInt(Utilities.getUuid().replace(/-/g,'').slice(0,8),16);}while(n>=4294000000);
  var code=('000000'+(n%1000000)).slice(-6);
  s.salt=newToken_();s.hash=hash_(s.salt+':'+code);s.expires=now+PAIR_TTL;
  savePair_(p,s);
  return {code:code,expiresAt:new Date(s.expires).toISOString()};
}
function setupSync(){
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    var p=PropertiesService.getScriptProperties();
    if(p.getProperty('SYNC_FILE_ID'))throw new Error('服務已初始化，請執行 createPairCode 或 resetSyncAccessAndPair。');
    var file=DriveApp.createFile(SYNC_FILE,JSON.stringify({revision:'',updatedAt:null,blob:null}),MimeType.PLAIN_TEXT);
    file.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);
    p.setProperty('SYNC_FILE_ID',file.getId());
    var pair=issuePair_(p);console.log('六位數配對碼（10分鐘內僅可使用一次）：'+pair.code);
  }finally{lock.releaseLock();}
}
// Owner-only editor action: create a code without revoking existing devices.
function createPairCode(){
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{var p=PropertiesService.getScriptProperties(),pair=issuePair_(p);console.log('六位數配對碼（10分鐘內僅可使用一次）：'+pair.code);}
  finally{lock.releaseLock();}
}
// Owner-only editor action for migration or revocation. Keeps the encrypted Drive file.
function resetSyncAccessAndPair(){
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    var p=PropertiesService.getScriptProperties();requireSetup_(p);
    p.deleteProperty('SYNC_TOKEN_HASH');p.deleteProperty('SYNC_DEVICE_HASHES');p.deleteProperty('SYNC_PAIR_STATE');
    var pair=issuePair_(p);console.log('已撤銷舊連線；新六位數配對碼（10分鐘內僅可使用一次）：'+pair.code);
  }finally{lock.releaseLock();}
}
function response_(data){return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}
function validBlob_(raw){
  if(typeof raw!=='string'||raw.length>MAX_BLOB)return false;
  try{
    var o=JSON.parse(raw);
    return o.v===1&&typeof o.s==='string'&&/^[A-Za-z0-9+/]{22}==$/.test(o.s)&&
      typeof o.i==='string'&&/^[A-Za-z0-9+/]{16}$/.test(o.i)&&
      typeof o.c==='string'&&o.c.length>=24&&o.c.length<=300000&&o.c.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(o.c);
  }catch(e){return false;}
}
function state_(p){
  var file=DriveApp.getFileById(p.getProperty('SYNC_FILE_ID'));
  var state=JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  if(typeof state.revision!=='string'||(state.blob!==null&&!validBlob_(state.blob)))throw new Error('雲端備份格式錯誤，請勿覆蓋');
  return {file:file,state:state};
}
function redeemPair_(p,req){
  var now=Date.now(),s=pairState_(p,now);
  if(s.blockedUntil>now)return {ok:false,error:'配對嘗試過多，請等待15分鐘後再試'};
  if(!s.hash||!s.expires||s.expires<=now)return {ok:false,error:'配對碼已失效，請重新產生六位數配對碼'};
  if(typeof req.code!=='string'||! /^[0-9]{6}$/.test(req.code))return {ok:false,error:'請輸入六位數配對碼'};
  if(!equal_(hash_(s.salt+':'+req.code),s.hash)){
    s.failures=(s.failures||0)+1;
    if(s.failures>=PAIR_MAX_FAILURES){s.blockedUntil=now+PAIR_WINDOW;delete s.hash;delete s.salt;delete s.expires;}
    savePair_(p,s);
    return {ok:false,error:s.blockedUntil>now?'配對嘗試過多，請等待15分鐘後再試':'配對碼錯誤或已失效'};
  }
  var hashes=deviceHashes_(p);
  if(hashes.length>=DEVICE_LIMIT)return {ok:false,error:'裝置數已達上限'};
  // Validate the backing file before consuming the code.
  var state=state_(p).state;
  var token=newToken_();hashes.push(hash_(token));
  // Lock serializes all claims; remove the one-time code before returning a token.
  p.setProperties({SYNC_DEVICE_HASHES:JSON.stringify(hashes),SYNC_PAIR_STATE:'{}'});
  return {ok:true,token:token,hasData:state.blob!==null};
}
function doGet(){return response_({ok:false,error:'僅接受經驗證的 POST 請求',version:2});}
function doPost(e){
  var lock;
  try{
    var raw=e&&e.postData&&e.postData.contents;
    if(!raw||raw.length>MAX_BLOB+2048)return response_({ok:false,error:'請求格式錯誤'});
    var req=JSON.parse(raw);
    if(!req||!['pair','pairStart','pull','push','revokeDevice'].includes(req.action))return response_({ok:false,error:'不支援的操作'});
    var p=PropertiesService.getScriptProperties();
    if(!p.getProperty('SYNC_FILE_ID'))return response_({ok:false,error:'同步服務尚未設定'});
    // Unauthenticated pairing attempts use exactly the same serialized global attempt counter.
    if(req.action!=='pair'&&!authorized_(p,req.token))return response_({ok:false,error:'裝置連線已失效，請重新配對'});
    lock=LockService.getScriptLock();
    if(!lock.tryLock(15000))return response_({ok:false,error:'同步服務忙碌，請稍後重試'});
    if(req.action==='pair')return response_(redeemPair_(p,req));
    if(!authorized_(p,req.token))return response_({ok:false,error:'裝置連線已失效，請重新配對'});
    if(req.action==='pairStart'){
      try{var pair=issuePair_(p);return response_({ok:true,code:pair.code,expiresAt:pair.expiresAt});}
      catch(e){return response_({ok:false,error:e.message});}
    }
    if(req.action==='revokeDevice'){
      var digest=hash_(req.token),hashes=deviceHashes_(p);
      p.setProperty('SYNC_DEVICE_HASHES',JSON.stringify(hashes.filter(function(h){return !equal_(h,digest);})));
      if(equal_(p.getProperty('SYNC_TOKEN_HASH'),digest))p.deleteProperty('SYNC_TOKEN_HASH');
      return response_({ok:true});
    }
    var stored=state_(p),state=stored.state;
    if(req.action==='pull')return response_({ok:true,revision:state.revision,updatedAt:state.updatedAt,blob:state.blob});
    if(typeof req.expectedRevision!=='string'||req.expectedRevision!==state.revision)return response_({ok:false,conflict:true,error:'雲端已有較新版本，請重新確認'});
    if(!validBlob_(req.blob))return response_({ok:false,error:'加密資料格式錯誤或過大'});
    var next={revision:Utilities.getUuid(),updatedAt:new Date().toISOString(),blob:req.blob};
    stored.file.setContent(JSON.stringify(next));
    return response_({ok:true,revision:next.revision,updatedAt:next.updatedAt});
  }catch(err){
    // No secrets or request bodies are written to logs.
    return response_({ok:false,error:'同步服務暫時無法完成，請確認部署及雲端檔案'});
  }finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
