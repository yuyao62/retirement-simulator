// Retirement simulator — private encrypted vault sync for Google Apps Script.
// Run setupSync once from the editor, then deploy as a Web app.
// No asset values or vault passwords are handled by this server.

var SYNC_FILE = 'retirement-vault-cloud.json';
var MAX_BLOB = 350000;

function hash_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(function(n) { return ('0' + ((n + 256) % 256).toString(16)).slice(-2); }).join('');
}
function equal_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
}
function setupSync() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var p = PropertiesService.getScriptProperties();
    if (p.getProperty('SYNC_FILE_ID') || p.getProperty('SYNC_TOKEN_HASH'))
      throw new Error('同步服務已設定。若要重新產生金鑰，請執行 rotateSyncToken。');
    var file = DriveApp.createFile(SYNC_FILE, JSON.stringify({revision:'', updatedAt:null, blob:null}), MimeType.PLAIN_TEXT);
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    var token = newToken_();
    p.setProperties({SYNC_FILE_ID:file.getId(), SYNC_TOKEN_HASH:hash_(token)});
    console.log('同步金鑰（請私下保管）：' + token);
  } finally { lock.releaseLock(); }
}
function rotateSyncToken() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var p = PropertiesService.getScriptProperties();
    if (!p.getProperty('SYNC_FILE_ID') || !p.getProperty('SYNC_TOKEN_HASH')) throw new Error('請先執行 setupSync。');
    var token = newToken_();
    p.setProperty('SYNC_TOKEN_HASH', hash_(token));
    console.log('新同步金鑰（舊金鑰立即失效）：' + token);
  } finally { lock.releaseLock(); }
}
function response_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function validBlob_(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_BLOB) return false;
  try {
    var o = JSON.parse(raw);
    return o.v === 1 && typeof o.s === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(o.s) &&
      typeof o.i === 'string' && /^[A-Za-z0-9+/]{16}$/.test(o.i) &&
      typeof o.c === 'string' && o.c.length >= 24 && o.c.length <= 300000 &&
      o.c.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(o.c);
  } catch (e) { return false; }
}
function doGet() {
  return response_({ok:false, error:'僅接受經同步金鑰驗證的 POST 請求'});
}
function doPost(e) {
  var lock;
  try {
    var raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > MAX_BLOB + 2048) return response_({ok:false,error:'請求格式錯誤'});
    var req = JSON.parse(raw);
    if (!req || typeof req.token !== 'string' || !/^[a-f0-9]{64}$/.test(req.token)) return response_({ok:false,error:'同步金鑰錯誤'});
    var p = PropertiesService.getScriptProperties();
    var tokenHash = p.getProperty('SYNC_TOKEN_HASH');
    var fileId = p.getProperty('SYNC_FILE_ID');
    if (!tokenHash || !fileId || !equal_(hash_(req.token), tokenHash)) return response_({ok:false,error:'同步金鑰錯誤或服務未設定'});
    if (!['pull','push'].includes(req.action)) return response_({ok:false,error:'不支援的操作'});
    lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) return response_({ok:false,error:'同步服務忙碌，請稍後重試'});
    if (!equal_(hash_(req.token), p.getProperty('SYNC_TOKEN_HASH'))) return response_({ok:false,error:'同步金鑰已更新'});
    var file = DriveApp.getFileById(fileId);
    var state = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
    if (typeof state.revision !== 'string' || (state.blob !== null && !validBlob_(state.blob))) return response_({ok:false,error:'雲端備份格式錯誤，請勿覆蓋'});
    if (req.action === 'pull') return response_({ok:true,revision:state.revision,updatedAt:state.updatedAt,blob:state.blob});
    if (typeof req.expectedRevision !== 'string' || req.expectedRevision !== state.revision)
      return response_({ok:false,conflict:true,error:'雲端已有較新版本，請重新確認'});
    if (!validBlob_(req.blob)) return response_({ok:false,error:'加密資料格式錯誤或過大'});
    var next = {revision:Utilities.getUuid(),updatedAt:new Date().toISOString(),blob:req.blob};
    file.setContent(JSON.stringify(next));
    return response_({ok:true,revision:next.revision,updatedAt:next.updatedAt});
  } catch (err) {
    // Do not log request bodies, tokens, or private data.
    return response_({ok:false,error:'同步服務暫時無法完成，請確認部署及雲端檔案'});
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
