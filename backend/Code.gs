/**
 * نظام الصنـدوق - Google Apps Script Backend (v2.0 - Hardened)
 * يعمل مع واجهة React PWA و Google Sheets
 *
 * ملاحظات الإعداد لأول مرة على نسخة جديدة:
 * 1. الصق هذا الكود داخل Extensions -> Apps Script في نسخة Google Sheet الاختبارية (وليس الإنتاج).
 * 2. اضبط المنطقة الزمنية للسكربت من Project Settings إلى Africa/Cairo.
 * 3. شغّل الدالة setup() مرة واحدة للتأكد من وجود جميع الأوراق والإعدادات.
 * 4. إن كانت ورقة Users تحتوي كلمات مرور نصية قديمة، شغّل migratePasswordsToHash() لترحيلها إلى SHA-256 + Salt.
 *    (يدعم الدخول أيضًا الترقية التلقائية الآمنة لأول دخول عند وجود كلمة مرور قديمة).
 * 5. انشر كـ Web App: Deploy -> New deployment -> Execute as: Me -> Who has access: Anyone.
 *
 * تنبيه: لا تشغّل أو تطبّق أي تعديل على Google Sheet الإنتاجية قبل اكتمال الاختبارات وموافقتك.
 */

const SHEET_NAMES = {
  USERS: 'Users',
  CUSTOMERS: 'Customers',
  TRANSACTIONS: 'Transactions',
  SETTINGS: 'Settings',
  DEAD: 'Dead',
  DEAD_ACTIONS: 'Dead_actions',
  IDEMPOTENCY: '_Idempotency'
};

const TIMEZONE = 'Africa/Cairo';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 ساعة
const SESSION_CACHE_TTL_SEC = 6 * 60 * 60; // أقصى مدة لـ CacheService هي 6 ساعات
const IDEMPOTENCY_CACHE_TTL_SEC = 6 * 60 * 60;
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_SEC = 5 * 60; // 5 دقائق
const SESSION_PROP_PREFIX = 'sess_';
const CACHE_LAST_UPDATE_KEY = 'LastUpdate';
const COMP_LAST2_CACHE_PREFIX = 'comp_last2_v_';
const COMP_LAST2_ACTIVE_KEY = 'comp_last2_active_key';
const MAX_CACHE_VALUE_CHARS = 90000;
const MAX_RECENT_TX = 151;
const MAX_RECENT_DEAD_TX = 150;
const MAX_CUSTOMER_HISTORY = 100;
const MAX_YEAR_EXPENSES = 500;

const ROLE_RULES = {
  // Public
  ping: ['public'],
  login: ['public'],
  // Authenticated (leader & collector)
  logout: ['leader', 'collector'],
  getData: ['leader', 'collector'],
  pollChanges: ['leader', 'collector'],
  getReport: ['leader', 'collector'],
  getComprehensiveReport: ['leader', 'collector'],
  getCustomerTransactions: ['leader', 'collector'],
  collect: ['leader', 'collector'],
  updateCustomerName: ['leader', 'collector'],
  deleteCustomer: ['leader', 'collector'], // للمحصل: فقط عميل معيّن له ومديونيته <= 0
  undoTransaction: ['leader', 'collector'], // لكل مستخدم عملياته فقط
  // Leader only
  addCustomer: ['leader'],
  topUpDebt: ['leader'],
  settle: ['leader'],
  expense: ['leader'],
  addCash: ['leader'],
  resetDaily: ['leader'],
  updateCustomerCollectors: ['leader'],
  fullSettlement: ['leader'],
  updateCustomerDebt: ['leader'],
  getYearExpenses: ['leader'],
  addDeadIncome: ['leader'],
  addDeadCase: ['leader'],
  addDeadExpense: ['leader']
};

const STATE_CHANGING_ACTIONS = {
  addCustomer: true,
  topUpDebt: true,
  collect: true,
  settle: true,
  expense: true,
  addCash: true,
  resetDaily: true,
  updateCustomerName: true,
  updateCustomerCollectors: true,
  deleteCustomer: true,
  fullSettlement: true,
  undoTransaction: true,
  updateCustomerDebt: true,
  addDeadIncome: true,
  addDeadCase: true,
  addDeadExpense: true
};

let _touchResult = null;

// =============================================================================
// HTTP Entry Points
// =============================================================================

function doGet() {
  return responseJSON({
    status: 'success',
    message: 'نظام الصنـدوق API يعمل بنجاح',
    version: '2.0.0'
  });
}

function doPost(e) {
  _touchResult = null;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return responseJSON({ status: 'error', code: 'BAD_REQUEST', message: 'طلب غير صالح' });
    }

    let params;
    try {
      params = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return responseJSON({ status: 'error', code: 'BAD_JSON', message: 'صيغة البيانات غير صالحة' });
    }

    const action = String(params.action || '').trim();
    const allowedRoles = ROLE_RULES[action];
    if (!allowedRoles) {
      return responseJSON({ status: 'error', code: 'UNKNOWN_ACTION', message: 'عملية غير معروفة' });
    }

    // 1. Public actions
    if (action === 'ping') {
      return responseJSON({ status: 'success', serverTime: Date.now() });
    }
    if (action === 'login') {
      return responseJSON(handleLogin(params.id, params.password));
    }

    // 2. Authenticate session token (mandatory for ALL other actions)
    const token = String(params.sessionToken || '').trim();
    const session = verifySession(token);
    if (!session) {
      return responseJSON({
        status: 'error',
        code: 'UNAUTHORIZED',
        message: 'انتهت الجلسة، يرجى تسجيل الدخول مجددًا'
      });
    }

    if (action === 'logout') {
      return responseJSON(handleLogout(token));
    }

    // 3. Enforce role-based authorization on server
    if (allowedRoles.indexOf(session.role) === -1) {
      return responseJSON({
        status: 'error',
        code: 'FORBIDDEN',
        message: 'ليست لديك صلاحية لتنفيذ هذه العملية'
      });
    }

    // 4. Write actions run strictly inside LockService (including idempotency check!)
    if (STATE_CHANGING_ACTIONS[action]) {
      const requestId = params.requestId ? String(params.requestId).trim() : '';
      const lock = LockService.getScriptLock();
      try {
        lock.waitLock(20000);
      } catch (lockErr) {
        return responseJSON({
          status: 'error',
          code: 'BUSY',
          message: 'الخادم مشغول حاليًا، يرجى المحاولة بعد ثوانٍ'
        });
      }

      try {
        // Re-verify session role isn't stale if critical, then check idempotency INSIDE lock
        if (requestId) {
          const duplicateResult = checkIdempotency(action, requestId);
          if (duplicateResult) {
            return responseJSON(duplicateResult);
          }
        }

        const result = executeAuthorizedAction(action, params, session);
        if (result && result.status === 'success') {
          if (requestId) {
            markRequestProcessed(requestId, action, result);
          }
          if (_touchResult) {
            result.version = _touchResult.version;
            result.prevVersion = _touchResult.prevVersion;
          }
        }
        return responseJSON(result);
      } finally {
        lock.releaseLock();
      }
    }

    // 5. Read-only authorized actions
    const readResult = executeAuthorizedAction(action, params, session);
    return responseJSON(readResult);
  } catch (error) {
    console.error('doPost Error:', error);
    return responseJSON({
      status: 'error',
      code: 'SERVER_ERROR',
      message: 'حدث خطأ غير متوقع في الخادم'
    });
  }
}

function executeAuthorizedAction(action, params, session) {
  switch (action) {
    case 'getData': return handleGetData(session);
    case 'pollChanges': return handlePollUpdates(params);
    case 'getReport': return handleGetMonthReport(params, session);
    case 'getComprehensiveReport': return handleGetComprehensiveReport(session);
    case 'getCustomerTransactions': return handleGetCustomerTransactions(params, session);
    case 'getYearExpenses': return handleGetYearExpenses();
    case 'addCustomer': return handleAddCustomer(params, session);
    case 'topUpDebt': return handleTopUp(params, session);
    case 'collect': return handleCollection(params, session);
    case 'settle': return handleSettlement(params, session);
    case 'expense': return handleExpense(params, session);
    case 'addCash': return handleAddCash(params, session);
    case 'resetDaily': return handleResetDaily();
    case 'updateCustomerName': return handleUpdateCustomerName(params, session);
    case 'updateCustomerCollectors': return handleUpdateCollectors(params);
    case 'deleteCustomer': return handleDeleteCustomer(params, session);
    case 'fullSettlement': return handleFullSettlement(params, session);
    case 'undoTransaction': return handleUndoTransaction(params, session);
    case 'updateCustomerDebt': return handleUpdateCustomerDebt(params, session);
    case 'addDeadIncome': return handleAddDeadIncome(params, session);
    case 'addDeadCase': return handleAddDeadCase(params);
    case 'addDeadExpense': return handleAddDeadExpense(params, session);
    default: return { status: 'error', code: 'UNKNOWN_ACTION', message: 'عملية غير معروفة' };
  }
}

// =============================================================================
// Whole-Number Money & Input Validation Helpers (Zero Decimals Policy)
// =============================================================================

/**
 * يرفع أي كسر عشري لأعلى عدد صحيح (مع حماية أخطاء IEEE-754 مثل 114.00000000000001 -> 114)
 * أمثلة: 10 -> 10, 10.01 -> 11, 10.5 -> 11, 1005 * 0.125 (125.625) -> 126
 */
function ceilMoney(val) {
  const num = Number(val);
  if (!isFinite(num)) return NaN;
  const cleaned = Math.round(num * 1e9) / 1e9;
  const result = Math.ceil(cleaned);
  return Object.is(result, -0) ? 0 : result;
}

function requirePositiveInt(val, label) {
  const num = Number(val);
  if (val === '' || val === null || val === undefined || !isFinite(num) || num <= 0) {
    return { error: 'يرجى إدخال قيمة صحيحة موجبة لـ ' + label };
  }
  const ceiled = ceilMoney(num);
  if (!isFinite(ceiled) || ceiled <= 0) {
    return { error: 'يرجى إدخال قيمة صحيحة موجبة لـ ' + label };
  }
  return { value: ceiled };
}

function requireNonNegativeInt(val, label) {
  const num = Number(val);
  if (val === '' || val === null || val === undefined || !isFinite(num) || num < 0) {
    return { error: 'يرجى إدخال قيمة صحيحة غير سالبة لـ ' + label };
  }
  return { value: ceilMoney(num) };
}

function requireInterestRate(val) {
  const num = Number(val);
  if (val === '' || val === null || val === undefined || !isFinite(num) || num < 0 || num > 10) {
    return { error: 'نسبة الفائدة غير صالحة' };
  }
  return { value: num };
}

function sanitizeCellText(val) {
  const s = String(val === null || val === undefined ? '' : val).trim();
  if (!s) return '';
  const first = s.charAt(0);
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return "'" + s;
  }
  return s;
}

function normalizeCollectorIds(input) {
  const raw = Array.isArray(input) ? input.join(',') : String(input || '');
  const matches = raw.match(/\d+/g) || [];
  const unique = [];
  for (let i = 0; i < matches.length; i++) {
    if (unique.indexOf(matches[i]) === -1) unique.push(matches[i]);
  }
  return unique;
}

function formatCollectorCell(ids) {
  if (!ids || ids.length === 0) return '';
  return "'" + ids.join(',');
}

// =============================================================================
// Security: Password Hashing (SHA-256 + Salt), Rate Limiting, Sessions
// =============================================================================

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]).toString(16);
    hex += (b.length === 1 ? '0' : '') + b;
  }
  return hex;
}

function sha256Hex(input) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
  return bytesToHex(digest);
}

const B64URL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] & 0xff;
    const has2 = i + 1 < bytes.length;
    const has3 = i + 2 < bytes.length;
    const b2 = has2 ? (bytes[i + 1] & 0xff) : 0;
    const b3 = has3 ? (bytes[i + 2] & 0xff) : 0;

    out += B64URL_CHARS.charAt(b1 >> 2);
    out += B64URL_CHARS.charAt(((b1 & 3) << 4) | (b2 >> 4));
    if (has2) out += B64URL_CHARS.charAt(((b2 & 15) << 2) | (b3 >> 6));
    if (has3) out += B64URL_CHARS.charAt(b3 & 63);
  }
  return out;
}

function hexToBytes(hexStr) {
  const clean = String(hexStr || '');
  const out = [];
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16) & 0xff);
  }
  return out;
}

function sha256Base64Url(input) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
  return bytesToBase64Url(digest);
}

function safeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  let diff = sA.length ^ sB.length;
  const maxLen = Math.max(sA.length, sB.length);
  for (let i = 0; i < maxLen; i++) {
    const cA = i < sA.length ? sA.charCodeAt(i) : 0;
    const cB = i < sB.length ? sB.charCodeAt(i) : 0;
    diff |= cA ^ cB;
  }
  return diff === 0;
}

/**
 * Compact Base64URL salted SHA-256 format: s2$<11-char salt>$<43-char hash> (58 chars total, full 256-bit security)
 */
function hashPassword(plainPassword) {
  const saltHex = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const salt = bytesToBase64Url(hexToBytes(saltHex));
  const hash = sha256Base64Url(salt + ':' + String(plainPassword));
  return 's2$' + salt + '$' + hash;
}

function verifyPassword(plainPassword, storedValue) {
  const plain = String(plainPassword || '').trim();
  const stored = String(storedValue || '').trim();
  if (!plain || !stored) return { ok: false, needsUpgrade: false };

  if (stored.indexOf('s2$') === 0) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { ok: false, needsUpgrade: false };
    const actual = sha256Base64Url(parts[1] + ':' + plain);
    return { ok: safeEqual(actual, parts[2]), needsUpgrade: false };
  }

  // Legacy hex SHA-256 compatibility: auto-upgrade to compact s2$ on next successful login
  if (stored.indexOf('sha256$') === 0) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { ok: false, needsUpgrade: false };
    const actual = sha256Hex(parts[1] + ':' + plain);
    const matched = safeEqual(actual, parts[2]);
    return { ok: matched, needsUpgrade: matched };
  }

  // Legacy plaintext compatibility: auto-upgrade to compact s2$ on successful login
  const matched = safeEqual(plain, stored);
  return { ok: matched, needsUpgrade: matched };
}

function formatUsersPasswordColumn(sheet) {
  if (!sheet) return;
  try {
    if (typeof sheet.setColumnWidth === 'function') {
      sheet.setColumnWidth(4, 115);
    }
    const lastRow = Math.max(1, sheet.getLastRow());
    if (
      typeof sheet.getRange === 'function' &&
      typeof SpreadsheetApp !== 'undefined' &&
      SpreadsheetApp.WrapStrategy &&
      SpreadsheetApp.WrapStrategy.CLIP
    ) {
      const range = sheet.getRange(1, 4, lastRow, 1);
      if (typeof range.setWrapStrategy === 'function') {
        range.setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
      }
    }
  } catch (err) {
    // Formatting is purely visual; never fail core auth/setup operations
  }
}

/**
 * دالة يدوية اختيارية لترحيل جميع كلمات المرور النصية القديمة في ورقة Users إلى صيغة s2$ المضغوطة (Base64 SHA-256 + Salt)
 */
function migratePasswordsToHash() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.USERS);
    if (!sheet) return { status: 'error', message: 'ورقة Users غير موجودة' };
    const data = sheet.getDataRange().getValues();
    let migrated = 0;
    let skipped = 0;
    let legacyHex = 0;
    for (let i = 1; i < data.length; i++) {
      const uid = String(data[i][0] || '').trim();
      const rawPass = String(data[i][3] || '').trim();
      if (!uid || !rawPass) continue;
      if (rawPass.indexOf('s2$') === 0) {
        skipped++;
        continue;
      }
      if (rawPass.indexOf('sha256$') === 0) {
        // Old hex hashes cannot be reversed; they auto-upgrade to s2$ on next successful login
        legacyHex++;
        continue;
      }
      sheet.getRange(i + 1, 4).setValue(hashPassword(rawPass));
      migrated++;
    }
    formatUsersPasswordColumn(sheet);
    return { status: 'success', migrated: migrated, alreadyHashed: skipped, legacyHexAutoUpgradeOnLogin: legacyHex };
  } finally {
    lock.releaseLock();
  }
}

function getLoginAttemptKey(userId) {
  return 'login_fail_' + userId;
}

function isLoginLocked(userId) {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get(getLoginAttemptKey(userId)) || 0);
  return count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedLogin(userId) {
  const cache = CacheService.getScriptCache();
  const key = getLoginAttemptKey(userId);
  const next = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(next), LOGIN_LOCKOUT_SEC);
}

function clearFailedLogins(userId) {
  CacheService.getScriptCache().remove(getLoginAttemptKey(userId));
}

function createSession(user) {
  const rawToken = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const tokenHash = sha256Hex(rawToken);
  const propKey = SESSION_PROP_PREFIX + tokenHash;
  const sessionObj = {
    userId: user.id,
    name: user.name,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS
  };
  const serialized = JSON.stringify(sessionObj);

  const props = PropertiesService.getScriptProperties();
  props.setProperty(propKey, serialized);
  CacheService.getScriptCache().put(propKey, serialized, SESSION_CACHE_TTL_SEC);

  // Lazy cleanup when property store grows
  cleanupExpiredSessionsIfNeeded(props);

  return { token: rawToken, expiresAt: sessionObj.exp };
}

function verifySession(rawToken) {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = sha256Hex(rawToken);
  const propKey = SESSION_PROP_PREFIX + tokenHash;

  const cache = CacheService.getScriptCache();
  let serialized = cache.get(propKey);
  if (!serialized) {
    serialized = PropertiesService.getScriptProperties().getProperty(propKey);
    if (!serialized) return null;
    try {
      const parsedCheck = JSON.parse(serialized);
      const remainingSec = Math.floor((parsedCheck.exp - Date.now()) / 1000);
      if (remainingSec <= 0) {
        PropertiesService.getScriptProperties().deleteProperty(propKey);
        return null;
      }
      cache.put(propKey, serialized, Math.min(remainingSec, SESSION_CACHE_TTL_SEC));
    } catch (e) {
      PropertiesService.getScriptProperties().deleteProperty(propKey);
      return null;
    }
  }

  try {
    const session = JSON.parse(serialized);
    if (!session || !session.userId || !session.role || Date.now() >= Number(session.exp)) {
      cache.remove(propKey);
      PropertiesService.getScriptProperties().deleteProperty(propKey);
      return null;
    }
    return session;
  } catch (e) {
    return null;
  }
}

function handleLogout(rawToken) {
  if (rawToken) {
    const tokenHash = sha256Hex(rawToken);
    const propKey = SESSION_PROP_PREFIX + tokenHash;
    CacheService.getScriptCache().remove(propKey);
    PropertiesService.getScriptProperties().deleteProperty(propKey);
  }
  return { status: 'success' };
}

function cleanupExpiredSessionsIfNeeded(props) {
  const all = props.getProperties();
  const keys = Object.keys(all);
  let sessCount = 0;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(SESSION_PROP_PREFIX) === 0) sessCount++;
  }
  if (sessCount < 100) return;

  const now = Date.now();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k.indexOf(SESSION_PROP_PREFIX) !== 0) continue;
    try {
      const obj = JSON.parse(all[k]);
      if (!obj || !obj.exp || now >= Number(obj.exp)) {
        props.deleteProperty(k);
      }
    } catch (e) {
      props.deleteProperty(k);
    }
  }
}

// =============================================================================
// Idempotency (MUST be called INSIDE LockService)
// =============================================================================

function buildDuplicateResponse(meta) {
  const res = { status: 'success', message: 'تم تنفيذ العملية مسبقًا', isDuplicate: true };
  if (meta && typeof meta === 'object') {
    if (meta.newId) res.newId = meta.newId;
    if (meta.txId) res.txId = meta.txId;
    if (meta.surplusTxId) res.surplusTxId = meta.surplusTxId;
  }
  return res;
}

function parseIdempotencyMeta(raw) {
  if (!raw || raw === '1') return null;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    return null;
  }
}

function checkIdempotency(action, requestId) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'req_' + requestId;
  const cached = cache.get(cacheKey);
  if (cached) {
    return buildDuplicateResponse(parseIdempotencyMeta(cached));
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // Persistent idempotency lookup in hidden _Idempotency sheet (survives 6h CacheService TTL)
  const idempSheet = ss.getSheetByName(SHEET_NAMES.IDEMPOTENCY);
  if (idempSheet) {
    const matchedRow = findRowByExactValue(idempSheet, 1, requestId);
    if (matchedRow !== -1) {
      const metaRaw = idempSheet.getRange(matchedRow, 2).getValue();
      const meta = parseIdempotencyMeta(metaRaw);
      cache.put(cacheKey, meta ? JSON.stringify(meta) : '1', IDEMPOTENCY_CACHE_TTL_SEC);
      return buildDuplicateResponse(meta);
    }
  }

  // Legacy fallback for pre-upgrade IDs stored directly in column A
  if (action === 'addDeadIncome' || action === 'addDeadExpense') {
    if (sheetHasIdInColumn(ss.getSheetByName(SHEET_NAMES.DEAD_ACTIONS), 1, requestId)) {
      cache.put(cacheKey, '1', IDEMPOTENCY_CACHE_TTL_SEC);
      return buildDuplicateResponse({ txId: requestId });
    }
  } else if (action === 'addDeadCase') {
    if (sheetHasIdInColumn(ss.getSheetByName(SHEET_NAMES.DEAD), 1, requestId)) {
      cache.put(cacheKey, '1', IDEMPOTENCY_CACHE_TTL_SEC);
      return buildDuplicateResponse({ newId: requestId });
    }
  } else if (action === 'addCustomer') {
    if (sheetHasIdInColumn(ss.getSheetByName(SHEET_NAMES.CUSTOMERS), 1, requestId)) {
      cache.put(cacheKey, '1', IDEMPOTENCY_CACHE_TTL_SEC);
      return buildDuplicateResponse({ newId: requestId });
    }
  } else {
    if (sheetHasIdInColumn(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS), 1, requestId)) {
      cache.put(cacheKey, '1', IDEMPOTENCY_CACHE_TTL_SEC);
      return buildDuplicateResponse({ txId: requestId });
    }
  }
  return null;
}

function markRequestProcessed(requestId, action, result) {
  const meta = {};
  if (result && result.newId) meta.newId = String(result.newId);
  if (result && result.txId) meta.txId = String(result.txId);
  if (result && result.surplusTxId) meta.surplusTxId = String(result.surplusTxId);
  const metaStr = Object.keys(meta).length > 0 ? JSON.stringify(meta) : '1';

  CacheService.getScriptCache().put('req_' + requestId, metaStr, IDEMPOTENCY_CACHE_TTL_SEC);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const idempSheet = ensureHiddenSheet(ss, SHEET_NAMES.IDEMPOTENCY, ['RequestID', 'Meta', 'Action', 'CreatedAt']);
  idempSheet.appendRow([sanitizeCellText(requestId), metaStr, String(action || ''), getEgyptTime()]);
}

function findRowByExactValue(sheet, colOneBased, targetId) {
  if (!sheet) return -1;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const idStr = String(targetId).trim();
  if (!idStr) return -1;

  if (typeof sheet.getRange === 'function') {
    const range = sheet.getRange(2, colOneBased, lastRow - 1, 1);
    if (typeof range.createTextFinder === 'function') {
      const match = range.createTextFinder(idStr).matchEntireCell(true).findNext();
      return match ? match.getRow() : -1;
    }
    const vals = range.getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][0]).trim() === idStr) return i + 2;
    }
  }
  return -1;
}

function sheetHasIdInColumn(sheet, colOneBased, targetId) {
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const idStr = String(targetId).trim();
  if (!idStr) return false;

  // Use TextFinder when available (fast exact match across whole column)
  if (typeof sheet.getRange === 'function') {
    const range = sheet.getRange(2, colOneBased, lastRow - 1, 1);
    if (typeof range.createTextFinder === 'function') {
      const match = range.createTextFinder(idStr).matchEntireCell(true).findNext();
      return !!match;
    }
    const vals = range.getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][0]).trim() === idStr) return true;
    }
  }
  return false;
}

// =============================================================================
// Auth Handlers
// =============================================================================

function handleLogin(id, password) {
  const trimId = extractId(id);
  const trimPass = String(password || '').trim();

  if (!trimId || !trimPass) {
    return { status: 'error', code: 'INVALID_CREDENTIALS', message: 'بيانات الدخول غير صحيحة' };
  }

  if (isLoginLocked(trimId)) {
    return {
      status: 'error',
      code: 'RATE_LIMITED',
      message: 'تم إيقاف المحاولات مؤقتًا لكثرة المحاولات الخاطئة. حاول بعد 5 دقائق'
    };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const usersSheet = ss.getSheetByName(SHEET_NAMES.USERS);
  if (!usersSheet) {
    return { status: 'error', code: 'SETUP_MISSING', message: 'قاعدة البيانات غير مهيأة' };
  }

  const data = usersSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const sheetId = String(data[i][0] || '').trim();
    if (sheetId !== trimId) continue;

    const verify = verifyPassword(trimPass, data[i][3]);
    if (!verify.ok) {
      recordFailedLogin(trimId);
      // NEVER log attempted passwords to Transactions sheet!
      return { status: 'error', code: 'INVALID_CREDENTIALS', message: 'بيانات الدخول غير صحيحة' };
    }

    clearFailedLogins(trimId);

    // Upgrade legacy plaintext password to salted SHA-256 hash automatically
    if (verify.needsUpgrade) {
      const lock = LockService.getScriptLock();
      if (lock.tryLock(5000)) {
        try {
          usersSheet.getRange(i + 1, 4).setValue(hashPassword(trimPass));
        } finally {
          lock.releaseLock();
        }
      }
    }

    const user = {
      id: sheetId,
      name: String(data[i][1] || ''),
      role: normalizeRole(data[i][2]),
      walletBalance: ceilMoney(data[i][4] || 0)
    };
    const sess = createSession(user);

    return {
      status: 'success',
      sessionToken: sess.token,
      expiresAt: sess.expiresAt,
      user: user
    };
  }

  recordFailedLogin(trimId);
  return { status: 'error', code: 'INVALID_CREDENTIALS', message: 'بيانات الدخول غير صحيحة' };
}

// =============================================================================
// Read Handlers (Role-Scoped & Timezone-Safe)
// =============================================================================

function handleGetData(session) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const isLeader = session.role === 'leader';

  const userRows = ss.getSheetByName(SHEET_NAMES.USERS).getDataRange().getValues();
  const cache = CacheService.getScriptCache();
  const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const txLastRow = txSheet ? txSheet.getLastRow() : 0;
  const nowParts = getCairoDateParts(new Date());
  const monthlyCacheKey = nowParts ? getMonthlyMapCacheKey(nowParts.year, nowParts.month) : '';
  let monthlyMap = null;
  if (monthlyCacheKey) {
    const cachedMonthly = cache.get(monthlyCacheKey);
    if (cachedMonthly) {
      try {
        const parsed = JSON.parse(cachedMonthly);
        if (parsed && typeof parsed === 'object') monthlyMap = parsed;
      } catch (e) {
        monthlyMap = null;
      }
    }
  }

  // Leader with warm monthlyMap cache only needs the recent tail (huge speedup on large sheets)
  const LEADER_TAIL_SCAN = 400;
  let allTxData = [];
  if (txLastRow >= 2) {
    if (isLeader && monthlyMap) {
      const startRow = Math.max(2, txLastRow - LEADER_TAIL_SCAN + 1);
      allTxData = txSheet.getRange(startRow, 1, txLastRow - startRow + 1, 7).getValues();
    } else {
      allTxData = txSheet.getRange(2, 1, txLastRow - 1, 7).getValues();
    }
  }

  if (!monthlyMap) {
    monthlyMap = {};
    for (let i = allTxData.length - 1; i >= 0; i--) {
      const row = allTxData[i];
      const type = String(row[1] || '');
      if (type !== 'collection' && type !== 'full_settlement') continue;
      const txParts = getCairoDateParts(row[3]);
      if (!txParts || !nowParts) continue;
      if (txParts.month === nowParts.month && txParts.year === nowParts.year) {
        const uid = extractParenthesizedId(row[4]);
        monthlyMap[uid] = ceilMoney((monthlyMap[uid] || 0) + Number(row[2] || 0));
      }
    }
    if (monthlyCacheKey) {
      cache.put(monthlyCacheKey, JSON.stringify(monthlyMap), SESSION_CACHE_TTL_SEC);
    }
  }

  const users = userRows.slice(1)
    .filter(function(r) { return String(r[0] || '').trim() !== ''; })
    .map(function(r) {
      const uid = String(r[0]).trim();
      return {
        id: uid,
        name: String(r[1] || ''),
        role: normalizeRole(r[2]),
        walletBalance: ceilMoney(r[4] || 0),
        monthlyCollected: ceilMoney(monthlyMap[uid] || 0)
      };
    })
    .filter(function(u) {
      // Collectors only receive their own profile/wallet details
      return isLeader || u.id === session.userId;
    });

  const custRows = ss.getSheetByName(SHEET_NAMES.CUSTOMERS).getDataRange().getValues();
  const customers = custRows.slice(1)
    .filter(function(r) { return r[0] && String(r[0]).trim() !== ''; })
    .map(function(r) {
      return {
        id: String(r[0]).trim(),
        name: String(r[1] || ''),
        totalDebt: ceilMoney(r[2] || 0),
        originalAmount: ceilMoney(r[3] || 0),
        collectorIds: normalizeCollectorIds(r[4]),
        status: String(r[5] || 'pending'),
        lastPaymentAmount: ceilMoney(r[6] || 0),
        lastPaymentDate: normalizeDateString(r[7])
      };
    })
    .filter(function(c) {
      return isLeader || c.collectorIds.indexOf(session.userId) !== -1;
    });

  const mappedTx = [];
  for (let i = allTxData.length - 1; i >= 0; i--) {
    const r = allTxData[i];
    const type = String(r[1] || '');
    // Hide internal system errors and internal delete audit markers from UI stream
    if (type === 'sys_error' || type === 'delete_customer') continue;
    const txUserId = extractParenthesizedId(r[4]);
    if (!isLeader && txUserId !== session.userId) continue;
    mappedTx.push({
      id: String(r[0] || ''),
      type: type,
      amount: ceilMoney(r[2] || 0),
      date: normalizeDateString(r[3]),
      userId: txUserId,
      customerId: extractParenthesizedId(r[5]),
      description: String(r[6] || '')
    });
    if (mappedTx.length >= MAX_RECENT_TX) break;
  }

  let transactions = mappedTx;

  // Dead actions (read-only visible to both, mutations leader-only)
  const deadActionsSheet = ss.getSheetByName(SHEET_NAMES.DEAD_ACTIONS);
  if (deadActionsSheet) {
    const daLastRow = deadActionsSheet.getLastRow();
    if (daLastRow >= 2) {
      const daStartRow = Math.max(2, daLastRow - MAX_RECENT_DEAD_TX + 1);
      const daNumRows = daLastRow - daStartRow + 1;
      const daData = deadActionsSheet.getRange(daStartRow, 1, daNumRows, 7).getValues();
      const deadTx = [];
      for (let i = daData.length - 1; i >= 0; i--) {
        const r = daData[i];
        deadTx.push({
          id: String(r[0] || ''),
          type: String(r[1] || ''),
          amount: ceilMoney(r[2] || 0),
          date: normalizeDateString(r[3]),
          userId: extractParenthesizedId(r[4]),
          customerId: extractParenthesizedId(r[5]),
          description: String(r[6] || '')
        });
      }
      transactions = transactions.concat(deadTx).sort(function(a, b) {
        return parseDateMillis(b.date) - parseDateMillis(a.date);
      });
    }
  }

  const settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const settings = settingsSheet.getDataRange().getValues();
  let cashBalance = 0;
  let marketDebt = 0;
  let version = 0;
  let deadBalance = 0;
  let deadSpent = 0;
  let managerName = null;

  for (let i = 1; i < settings.length; i++) {
    const k = String(settings[i][0] || '').trim();
    const v = settings[i][1];
    if (k === 'CashBalance') cashBalance = ceilMoney(v || 0);
    else if (k === 'MarketDebt') marketDebt = ceilMoney(v || 0);
    else if (k === 'LastUpdate') version = Number(v || 0);
    else if (k === 'DeadBalance') deadBalance = ceilMoney(v || 0);
    else if (k === 'DeadSpent') deadSpent = ceilMoney(v || 0);
    else if (k === 'ManagerName') managerName = String(v || '');
  }

  if (managerName === null) {
    managerName = 'الحاج / محمد صبحي';
  }

  if (cache.get(CACHE_LAST_UPDATE_KEY) === null) {
    cache.put(CACHE_LAST_UPDATE_KEY, String(version), SESSION_CACHE_TTL_SEC);
  }

  let deadCases = [];
  const deadSheet = ss.getSheetByName(SHEET_NAMES.DEAD);
  if (deadSheet) {
    const deadRows = deadSheet.getDataRange().getValues();
    if (deadRows.length > 1) {
      deadCases = deadRows.slice(1)
        .filter(function(r) { return String(r[0] || '').trim() !== ''; })
        .map(function(r) {
          return {
            id: String(r[0]).trim(),
            name: String(r[1] || ''),
            totalDispensed: ceilMoney(r[2] || 0),
            status: String(r[3] || 'active'),
            createdAt: normalizeDateString(r[4])
          };
        });
    }
  }

  return {
    status: 'success',
    version: version,
    data: {
      users: users,
      customers: customers,
      transactions: transactions,
      // Do not leak treasury totals to collectors
      cashBalance: isLeader ? cashBalance : 0,
      marketDebt: isLeader ? marketDebt : 0,
      deadCases: deadCases,
      deadBalance: deadBalance,
      deadSpent: deadSpent,
      managerName: managerName
    }
  };
}

function handlePollUpdates(p) {
  const clientVer = Number(p.clientVersion || 0);
  const cache = CacheService.getScriptCache();
  const cachedVer = cache.get(CACHE_LAST_UPDATE_KEY);
  let serverVer = 0;

  if (cachedVer !== null) {
    serverVer = Number(cachedVer);
  } else {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const s = ss.getSheetByName(SHEET_NAMES.SETTINGS);
    const d = s.getDataRange().getValues();
    for (let i = 1; i < d.length; i++) {
      if (String(d[i][0] || '').trim() === 'LastUpdate') {
        serverVer = Number(d[i][1] || 0);
        break;
      }
    }
    cache.put(CACHE_LAST_UPDATE_KEY, String(serverVer), SESSION_CACHE_TTL_SEC);
  }

  return {
    status: 'success',
    updated: serverVer > clientVer,
    version: serverVer
  };
}

function handleGetMonthReport(p, session) {
  const month = Number(p.month);
  const year = Number(p.year);
  if (!isFinite(month) || month < 1 || month > 12 || !isFinite(year) || year < 2000 || year > 2100) {
    return { status: 'error', message: 'الشهر أو السنة غير صالحة' };
  }

  // Collectors may only query their own report
  const targetCollectorId = session.role === 'leader' ? extractId(p.collectorId) : session.userId;
  if (!targetCollectorId) {
    return { status: 'error', message: 'يرجى تحديد محصل صحيح' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const customers = ss.getSheetByName(SHEET_NAMES.CUSTOMERS).getDataRange().getValues().slice(1);
  const txRows = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS).getDataRange().getValues().slice(1);

  const paidSet = {};
  for (let i = txRows.length - 1; i >= 0; i--) {
    const t = txRows[i];
    const tType = String(t[1] || '');
    if (tType !== 'collection' && tType !== 'full_settlement') continue;
    const parts = getCairoDateParts(t[3]);
    if (parts && parts.month === month && parts.year === year) {
      const custId = extractParenthesizedId(t[5]);
      if (!custId) continue;
      if (!paidSet[custId]) paidSet[custId] = { ids: [], names: [] };
      const rawUser = String(t[4] || '').trim();
      const payerId = extractParenthesizedId(rawUser);
      const payerName = rawUser.replace(/\s*\([^)]+\)\s*$/, '').trim() || payerId;
      if (payerId && paidSet[custId].ids.indexOf(payerId) === -1) {
        paidSet[custId].ids.push(payerId);
        paidSet[custId].names.push(payerName);
      }
    }
  }

  const paid = [];
  const notPaid = [];
  for (let i = 0; i < customers.length; i++) {
    const c = customers[i];
    const cId = String(c[0] || '').trim();
    if (!cId) continue;
    const cIds = normalizeCollectorIds(c[4]);
    if (cIds.indexOf(targetCollectorId) === -1) continue;
    const paidInfo = paidSet[cId];
    if (paidInfo) {
      paid.push({
        id: cId,
        name: String(c[1] || ''),
        collectedBy: paidInfo.names,
        collectedByOther: paidInfo.ids.length > 0 && paidInfo.ids.indexOf(targetCollectorId) === -1
      });
    } else {
      notPaid.push({ id: cId, name: String(c[1] || '') });
    }
  }

  return { status: 'success', data: { paid: paid, notPaid: notPaid } };
}

function handleGetComprehensiveReport(session) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const isLeader = session.role === 'leader';
  const cache = CacheService.getScriptCache();

  // Read Settings once to get authoritative data version + leader balances
  const settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const settingsRows = settingsSheet ? settingsSheet.getDataRange().getValues() : [];
  let cashBalance = 0;
  let deadBalance = 0;
  let dataVersion = 0;
  for (let i = 1; i < settingsRows.length; i++) {
    const k = String(settingsRows[i][0] || '').trim();
    const v = settingsRows[i][1];
    if (k === 'CashBalance') cashBalance = ceilMoney(v || 0);
    else if (k === 'DeadBalance') deadBalance = ceilMoney(v || 0);
    else if (k === 'LastUpdate') dataVersion = Number(v || 0);
  }
  const cachedVersion = cache.get(CACHE_LAST_UPDATE_KEY);
  if (cachedVersion !== null && !isNaN(Number(cachedVersion)) && Number(cachedVersion) > dataVersion) {
    dataVersion = Number(cachedVersion);
  }

  const custRows = ss.getSheetByName(SHEET_NAMES.CUSTOMERS).getDataRange().getValues();
  const allowedCustomers = [];
  const allowedMap = {};

  for (let i = 1; i < custRows.length; i++) {
    const r = custRows[i];
    const cid = String(r[0] || '').trim();
    if (!cid) continue;
    const collectorIds = normalizeCollectorIds(r[4]);
    if (!isLeader && collectorIds.indexOf(session.userId) === -1) continue;
    const cust = {
      id: cid,
      name: String(r[1] || ''),
      totalDebt: ceilMoney(r[2] || 0),
      originalAmount: ceilMoney(r[3] || 0),
      collectorIds: collectorIds,
      status: String(r[5] || 'pending'),
      lastPaymentAmount: ceilMoney(r[6] || 0),
      lastPaymentDate: normalizeDateString(r[7]),
      prevPaymentAmount: 0,
      prevPaymentDate: ''
    };
    allowedCustomers.push(cust);
    allowedMap[cid] = cust;
  }

  // Version-keyed cache of compact last-2 payment tuples across ALL customers:
  // { [cid]: [[lastAmt, lastDate], [prevAmt, prevDate]] }
  // Any write bumps LastUpdate via touchDatabaseInCtx() so accuracy is always 100%.
  const last2CacheKey = COMP_LAST2_CACHE_PREFIX + String(dataVersion);
  let last2Map = null;
  if (dataVersion > 0) {
    const cachedLast2 = cache.get(last2CacheKey);
    if (cachedLast2) {
      try {
        const parsed = JSON.parse(cachedLast2);
        if (parsed && typeof parsed === 'object') last2Map = parsed;
      } catch (e) {
        last2Map = null;
      }
    }
  }

  if (!last2Map) {
    const topByCustomer = {};
    const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    if (txSheet && txSheet.getLastRow() >= 2) {
      const txData = txSheet.getRange(2, 1, txSheet.getLastRow() - 1, 6).getValues();
      for (let i = txData.length - 1; i >= 0; i--) {
        const row = txData[i];
        const type = String(row[1] || '').trim();
        if (type !== 'collection' && type !== 'full_settlement') continue;
        const cid = extractParenthesizedId(row[5]);
        if (!cid) continue;

        const dateStr = normalizeDateString(row[3]);
        const ts = parseDateMillis(dateStr);
        const entry = {
          amount: ceilMoney(row[2] || 0),
          date: dateStr,
          ts: isFinite(ts) ? ts : 0,
          rowIdx: i
        };

        let list = topByCustomer[cid];
        if (!list) {
          topByCustomer[cid] = [entry];
        } else if (list.length < 2) {
          list.push(entry);
          list.sort(function(a, b) {
            return (b.ts - a.ts) || (b.rowIdx - a.rowIdx);
          });
        } else {
          const second = list[1];
          if (entry.ts > second.ts || (entry.ts === second.ts && entry.rowIdx > second.rowIdx)) {
            list[1] = entry;
            list.sort(function(a, b) {
              return (b.ts - a.ts) || (b.rowIdx - a.rowIdx);
            });
          }
        }
      }
    }

    last2Map = {};
    const cids = Object.keys(topByCustomer);
    for (let i = 0; i < cids.length; i++) {
      const id = cids[i];
      const arr = topByCustomer[id];
      const compact = [];
      for (let j = 0; j < arr.length; j++) {
        compact.push([arr[j].amount, arr[j].date]);
      }
      last2Map[id] = compact;
    }

    if (dataVersion > 0) {
      try {
        const serialized = JSON.stringify(last2Map);
        if (serialized.length < MAX_CACHE_VALUE_CHARS) {
          cache.put(last2CacheKey, serialized, SESSION_CACHE_TTL_SEC);
          cache.put(COMP_LAST2_ACTIVE_KEY, last2CacheKey, SESSION_CACHE_TTL_SEC);
        }
      } catch (e) {
        // Safely skip cache on serialization / quota error
      }
    }
  }

  let totalRemaining = 0;
  for (let i = 0; i < allowedCustomers.length; i++) {
    const cust = allowedCustomers[i];
    const payments = last2Map[cust.id];
    if (payments && payments.length > 0) {
      cust.lastPaymentAmount = ceilMoney(payments[0][0] || 0);
      cust.lastPaymentDate = String(payments[0][1] || '');
      if (payments.length > 1) {
        cust.prevPaymentAmount = ceilMoney(payments[1][0] || 0);
        cust.prevPaymentDate = String(payments[1][1] || '');
      }
    }
    totalRemaining = ceilMoney(totalRemaining + (cust.totalDebt > 0 ? cust.totalDebt : 0));
  }

  allowedCustomers.sort(function(a, b) {
    const aMs = a.lastPaymentDate ? parseDateMillis(a.lastPaymentDate) : 0;
    const bMs = b.lastPaymentDate ? parseDateMillis(b.lastPaymentDate) : 0;
    return (isFinite(bMs) ? bMs : 0) - (isFinite(aMs) ? aMs : 0);
  });

  let fundSummary = null;
  if (isLeader) {
    const userRows = ss.getSheetByName(SHEET_NAMES.USERS).getDataRange().getValues();
    let collectorsWalletTotal = 0;
    for (let i = 1; i < userRows.length; i++) {
      const uid = String(userRows[i][0] || '').trim();
      if (!uid) continue;
      if (normalizeRole(userRows[i][2]) === 'collector') {
        collectorsWalletTotal = ceilMoney(collectorsWalletTotal + ceilMoney(userRows[i][4] || 0));
      }
    }

    fundSummary = {
      cashBalance: cashBalance,
      deadBalance: deadBalance,
      collectorsWalletTotal: collectorsWalletTotal,
      totalRemaining: totalRemaining,
      totalFundValue: ceilMoney(cashBalance + totalRemaining)
    };
  }

  return {
    status: 'success',
    data: {
      version: dataVersion,
      customers: allowedCustomers,
      totalRemaining: totalRemaining,
      fundSummary: fundSummary,
      generatedAt: normalizeDateString(new Date())
    }
  };
}

function handleGetCustomerTransactions(p, session) {
  const customerId = String(p.customerId || '').trim();
  if (!customerId) return { status: 'error', message: 'معرّف العميل مطلوب' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const custData = custSheet.getDataRange().getValues();
  let customerFound = null;
  for (let i = 1; i < custData.length; i++) {
    if (String(custData[i][0] || '').trim() === customerId) {
      customerFound = {
        collectorIds: normalizeCollectorIds(custData[i][4])
      };
      break;
    }
  }
  if (!customerFound) {
    return { status: 'error', message: 'العميل غير موجود' };
  }
  if (session.role !== 'leader' && customerFound.collectorIds.indexOf(session.userId) === -1) {
    return { status: 'error', code: 'FORBIDDEN', message: 'ليست لديك صلاحية لعرض سجل هذا العميل' };
  }

  const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const data = txSheet.getDataRange().getValues();
  const transactions = [];

  for (let i = data.length - 1; i >= 1; i--) {
    const row = data[i];
    const type = String(row[1] || '');
    if (type === 'sys_error' || type === 'delete_customer') continue;
    const cid = extractParenthesizedId(row[5]);
    if (cid === customerId) {
      transactions.push({
        id: String(row[0] || ''),
        type: type,
        amount: ceilMoney(row[2] || 0),
        date: normalizeDateString(row[3]),
        userId: extractParenthesizedId(row[4]),
        customerId: cid,
        description: String(row[6] || '')
      });
      if (transactions.length >= MAX_CUSTOMER_HISTORY) break;
    }
  }

  transactions.sort(function(a, b) {
    return parseDateMillis(b.date) - parseDateMillis(a.date);
  });

  return { status: 'success', transactions: transactions };
}

function handleGetYearExpenses() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const data = txSheet.getDataRange().getValues();
  const currentYear = getCairoDateParts(new Date()).year;

  const expenses = [];
  let truncated = false;
  // Full scan (do not break early in case rows aren't strictly sorted)
  for (let i = data.length - 1; i >= 1; i--) {
    const row = data[i];
    if (String(row[1] || '') !== 'expense') continue;
    const parts = getCairoDateParts(row[3]);
    if (parts && parts.year === currentYear) {
      if (expenses.length >= MAX_YEAR_EXPENSES) {
        truncated = true;
        break;
      }
      expenses.push({
        id: String(row[0] || ''),
        type: 'expense',
        amount: ceilMoney(row[2] || 0),
        date: normalizeDateString(row[3]),
        userId: extractParenthesizedId(row[4]),
        description: String(row[6] || '')
      });
    }
  }

  expenses.sort(function(a, b) {
    return parseDateMillis(b.date) - parseDateMillis(a.date);
  });

  return { status: 'success', expenses: expenses, truncated: truncated };
}

// =============================================================================
// Write Handlers (Strict Validation, Integer-Only Math, Single-Pass Reads)
// =============================================================================

function handleAddCustomer(p, session) {
  const name = sanitizeCellText(p.name);
  if (!name) return { status: 'error', message: 'يرجى إدخال اسم العميل' };

  const origCheck = requirePositiveInt(p.originalAmount, 'المبلغ الأصلي');
  if (origCheck.error) return { status: 'error', message: origCheck.error };

  const rateCheck = requireInterestRate(p.interestRate);
  if (rateCheck.error) return { status: 'error', message: rateCheck.error };

  const collectorIds = normalizeCollectorIds(p.collectorIds || p.collectorId);
  if (collectorIds.length === 0) {
    return { status: 'error', message: 'يرجى اختيار محصل واحد على الأقل' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const usersData = ss.getSheetByName(SHEET_NAMES.USERS).getDataRange().getValues();
  for (let i = 0; i < collectorIds.length; i++) {
    if (!findUserInMatrix(usersData, collectorIds[i])) {
      return { status: 'error', message: 'المحصل المحدد غير موجود: ' + collectorIds[i] };
    }
  }

  const originalAmount = origCheck.value;
  const settingsCtx = loadSettingsContext(ss);
  const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
  if (originalAmount > currentCash) {
    return { status: 'error', message: 'رصيد الخزينة غير كافٍ لصرف السلفة (المتاح: ' + currentCash + ')' };
  }

  const profit = ceilMoney(originalAmount * rateCheck.value);
  const totalDebt = originalAmount + profit;
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const newId = allocateSequenceId(ss, settingsCtx, 'C-', 'Seq_Customer', SHEET_NAMES.CUSTOMERS, 4);
  const txId = allocateTxId(ss, settingsCtx);

  custSheet.appendRow([
    newId,
    name,
    totalDebt,
    originalAmount,
    formatCollectorCell(collectorIds),
    'pending',
    0,
    ''
  ]);

  updateSettingInCtx(settingsCtx, 'CashBalance', -originalAmount, true);
  updateSettingInCtx(settingsCtx, 'MarketDebt', totalDebt, true);

  logTransaction(
    ss,
    'new_customer',
    totalDebt,
    session.userId,
    newId,
    'New Loan (Orig: ' + originalAmount + ', Int: ' + (Math.round(rateCheck.value * 10000) / 100) + '%)',
    txId,
    { id: session.userId, name: session.name },
    { id: newId, name: name }
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', newId: newId, txId: txId, totalDebt: totalDebt, originalAmount: originalAmount };
}

function handleTopUp(p, session) {
  const customerId = String(p.customerId || '').trim();
  const origCheck = requirePositiveInt(p.originalAmount, 'مبلغ الزيادة');
  if (origCheck.error) return { status: 'error', message: origCheck.error };

  const rateCheck = requireInterestRate(p.interestRate);
  if (rateCheck.error) return { status: 'error', message: rateCheck.error };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(custSheet, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  const addOrig = origCheck.value;
  const settingsCtx = loadSettingsContext(ss);
  const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
  if (addOrig > currentCash) {
    return { status: 'error', message: 'رصيد الخزينة غير كافٍ لصرف الزيادة (المتاح: ' + currentCash + ')' };
  }

  const addProfit = ceilMoney(addOrig * rateCheck.value);
  const addDebt = addOrig + addProfit;

  const curRowData = custSheet.getRange(rowIndex, 2, 1, 3).getValues()[0];
  const custName = String(curRowData[0] || '');
  const curDebt = ceilMoney(curRowData[1] || 0);
  const curOrig = ceilMoney(curRowData[2] || 0);

  custSheet.getRange(rowIndex, 3, 1, 2).setValues([[curDebt + addDebt, curOrig + addOrig]]);
  custSheet.getRange(rowIndex, 6).setValue('pending');

  updateSettingInCtx(settingsCtx, 'CashBalance', -addOrig, true);
  updateSettingInCtx(settingsCtx, 'MarketDebt', addDebt, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'topup',
    addDebt,
    session.userId,
    customerId,
    'Top Up (Orig: ' + addOrig + ', Int: ' + (Math.round(rateCheck.value * 10000) / 100) + '%)',
    txId,
    { id: session.userId, name: session.name },
    { id: customerId, name: custName }
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId, addedDebt: addDebt, newTotalDebt: curDebt + addDebt };
}

function handleCollection(p, session) {
  const customerId = String(p.customerId || '').trim();
  const amtCheck = requirePositiveInt(p.amount, 'مبلغ التحصيل');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const amount = amtCheck.value;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(custSheet, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  const custRow = custSheet.getRange(rowIndex, 2, 1, 7).getValues()[0];
  const custName = String(custRow[0] || '');
  const curDebt = ceilMoney(custRow[1] || 0);
  const curOrig = ceilMoney(custRow[2] || 0);
  const collectorIds = normalizeCollectorIds(custRow[3]);

  if (session.role !== 'leader' && collectorIds.indexOf(session.userId) === -1) {
    return { status: 'error', code: 'FORBIDDEN', message: 'هذا العميل غير معيّن لك' };
  }
  if (curDebt <= 0) {
    return { status: 'error', message: 'تم سداد مديونية هذا العميل بالكامل بالفعل' };
  }

  const debtPayment = Math.min(amount, curDebt);
  const surplus = ceilMoney(amount - debtPayment); // >= 0
  const newDebt = ceilMoney(curDebt - debtPayment); // ALWAYS >= 0
  const newStatus = newDebt === 0 ? 'done' : 'pending';
  const nowStr = getEgyptTime();

  custSheet.getRange(rowIndex, 3, 1, 6).setValues([[
    newDebt,
    curOrig,
    formatCollectorCell(collectorIds),
    newStatus,
    debtPayment,
    nowStr
  ]]);

  const settingsCtx = loadSettingsContext(ss);
  const usersSheet = ss.getSheetByName(SHEET_NAMES.USERS);
  const userInfo = lookupUserFromSheet(usersSheet, session.userId);
  if (session.role === 'leader') {
    updateSettingInCtx(settingsCtx, 'CashBalance', amount, true);
  } else if (userInfo) {
    usersSheet.getRange(userInfo.rowIndex, 5, 1, 2).setValues([[
      ceilMoney(userInfo.walletBalance + amount),
      ceilMoney(userInfo.monthlyCollected + debtPayment)
    ]]);
  }

  updateSettingInCtx(settingsCtx, 'MarketDebt', -debtPayment, true);

  const baseTxId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'collection',
    debtPayment,
    session.userId,
    customerId,
    surplus > 0 ? ('Collection (Surplus: ' + surplus + ')') : 'Collection',
    baseTxId,
    { id: session.userId, name: session.name },
    { id: customerId, name: custName }
  );

  let surplusTxId = '';
  if (surplus > 0) {
    surplusTxId = baseTxId + 'S';
    const isLeader = session.role === 'leader';
    const surplusType = isLeader ? 'add_cash' : 'surplus';
    const surplusNote = isLeader
      ? ('فائض/إكرامية سداد من العميل: ' + custName + ' (المتبقي: ' + curDebt + '، المدفوع: ' + amount + ')')
      : ('فائض/إكرامية سداد من العميل: ' + custName + ' (ضمن عهدة المحصل — المتبقي: ' + curDebt + '، المدفوع: ' + amount + ')');
    logTransaction(
      ss,
      surplusType,
      surplus,
      session.userId,
      customerId,
      surplusNote,
      surplusTxId,
      { id: session.userId, name: session.name },
      { id: customerId, name: custName }
    );
  }

  touchDatabaseInCtx(settingsCtx);

  const response = {
    status: 'success',
    txId: baseTxId,
    newDebt: newDebt,
    paidToDebt: debtPayment,
    surplus: surplus,
    customerStatus: newStatus
  };
  if (surplusTxId) response.surplusTxId = surplusTxId;
  return response;
}

function handleFullSettlement(p, session) {
  const customerId = String(p.customerId || '').trim();
  const amtCheck = requireNonNegativeInt(p.amount, 'المبلغ المستلم');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const receivedAmount = amtCheck.value;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(custSheet, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  const custRow = custSheet.getRange(rowIndex, 2, 1, 7).getValues()[0];
  const custName = String(custRow[0] || '');
  const curDebt = ceilMoney(custRow[1] || 0);
  const curOrig = ceilMoney(custRow[2] || 0);
  const collectorIds = normalizeCollectorIds(custRow[3]);

  if (curDebt <= 0) {
    return { status: 'error', message: 'لا توجد مديونية قائمة لتسويتها' };
  }
  if (receivedAmount > curDebt) {
    return { status: 'error', message: 'المبلغ المستلم أكبر من المديونية المتبقية' };
  }

  const discount = ceilMoney(curDebt - receivedAmount);
  const nowStr = getEgyptTime();

  custSheet.getRange(rowIndex, 3, 1, 6).setValues([[
    0,
    curOrig,
    formatCollectorCell(collectorIds),
    'settled',
    receivedAmount,
    nowStr
  ]]);

  const settingsCtx = loadSettingsContext(ss);
  updateSettingInCtx(settingsCtx, 'CashBalance', receivedAmount, true);
  updateSettingInCtx(settingsCtx, 'MarketDebt', -curDebt, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'full_settlement',
    receivedAmount,
    session.userId,
    customerId,
    'Full Settlement (Disc: ' + discount + ')',
    txId,
    { id: session.userId, name: session.name },
    { id: customerId, name: custName }
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId, discount: discount };
}

function handleSettlement(p, session) {
  const collectorId = extractId(p.collectorId);
  if (!collectorId) return { status: 'error', message: 'كود المحصل غير صالح' };

  const amtCheck = requirePositiveInt(p.amount, 'مبلغ التوريد');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const amt = amtCheck.value;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const uSheet = ss.getSheetByName(SHEET_NAMES.USERS);
  const userInfo = lookupUserFromSheet(uSheet, collectorId);
  if (!userInfo) return { status: 'error', message: 'المحصل غير موجود' };
  if (userInfo.role === 'leader') return { status: 'error', message: 'لا يمكن توريد عهدة لمدير' };

  const curWall = ceilMoney(userInfo.walletBalance || 0);
  if (amt > curWall) {
    return { status: 'error', message: 'المبلغ المطلوب توريده أكبر من عهدة المحصل (' + curWall + ')' };
  }

  uSheet.getRange(userInfo.rowIndex, 5).setValue(ceilMoney(curWall - amt));

  const settingsCtx = loadSettingsContext(ss);
  updateSettingInCtx(settingsCtx, 'CashBalance', amt, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'handover',
    amt,
    session.userId,
    '',
    'Handover from ' + userInfo.name + '|COL:' + collectorId,
    txId,
    { id: session.userId, name: session.name },
    null
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId, newWalletBalance: ceilMoney(curWall - amt) };
}

function handleExpense(p, session) {
  const amtCheck = requirePositiveInt(p.amount, 'مبلغ المصروف');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const desc = sanitizeCellText(p.description);
  if (!desc) return { status: 'error', message: 'يرجى إدخال وصف المصروف' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
  if (amtCheck.value > currentCash) {
    return { status: 'error', message: 'رصيد الخزينة غير كافٍ لتسجيل المصروف (المتاح: ' + currentCash + ')' };
  }
  updateSettingInCtx(settingsCtx, 'CashBalance', -amtCheck.value, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'expense',
    amtCheck.value,
    session.userId,
    '',
    desc,
    txId,
    { id: session.userId, name: session.name },
    null
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId };
}

function handleAddCash(p, session) {
  const amtCheck = requirePositiveInt(p.amount, 'مبلغ الإيداع');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const desc = sanitizeCellText(p.description || 'إيداع نقدي');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  updateSettingInCtx(settingsCtx, 'CashBalance', amtCheck.value, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'add_cash',
    amtCheck.value,
    session.userId,
    '',
    desc,
    txId,
    { id: session.userId, name: session.name },
    null
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId };
}

function handleResetDaily() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const lastRow = s.getLastRow();
  if (lastRow > 1) {
    const data = s.getRange(2, 3, lastRow - 1, 4).getValues(); // TotalDebt..Status
    const statusUpdates = [];
    for (let i = 0; i < data.length; i++) {
      const debt = ceilMoney(data[i][0] || 0);
      const curStatus = String(data[i][3] || 'pending');
      // Only reset customers who STILL owe money — preserve archived 'done'/'settled' records!
      statusUpdates.push([debt > 0 ? 'pending' : curStatus]);
    }
    s.getRange(2, 6, statusUpdates.length, 1).setValues(statusUpdates);
  }

  const settingsCtx = loadSettingsContext(ss);
  touchDatabaseInCtx(settingsCtx);
  return { status: 'success' };
}

function handleUpdateCustomerName(p, session) {
  const customerId = String(p.customerId || '').trim();
  const newName = sanitizeCellText(p.newName);
  if (!newName) return { status: 'error', message: 'يرجى إدخال اسم صحيح' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(s, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  const rowVals = s.getRange(rowIndex, 2, 1, 4).getValues()[0];
  const oldName = String(rowVals[0] || '');
  const collectorIds = normalizeCollectorIds(rowVals[3]);

  if (session.role !== 'leader' && collectorIds.indexOf(session.userId) === -1) {
    return { status: 'error', code: 'FORBIDDEN', message: 'ليست لديك صلاحية لتعديل هذا العميل' };
  }

  if (oldName !== newName) {
    s.getRange(rowIndex, 2).setValue(newName);
    const settingsCtx = loadSettingsContext(ss);
    const txId = allocateTxId(ss, settingsCtx);
    logTransaction(
      ss,
      'update_name',
      0,
      session.userId,
      customerId,
      'Name changed: ' + oldName + ' -> ' + newName,
      txId,
      { id: session.userId, name: session.name },
      { id: customerId, name: newName }
    );
    touchDatabaseInCtx(settingsCtx);
    return { status: 'success', txId: txId };
  }
  return { status: 'success' };
}

function handleUpdateCollectors(p) {
  const customerId = String(p.customerId || '').trim();
  const collectorIds = normalizeCollectorIds(p.collectorIds);
  if (collectorIds.length === 0) {
    return { status: 'error', message: 'يرجى اختيار محصل واحد على الأقل' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const usersData = ss.getSheetByName(SHEET_NAMES.USERS).getDataRange().getValues();
  for (let i = 0; i < collectorIds.length; i++) {
    if (!findUserInMatrix(usersData, collectorIds[i])) {
      return { status: 'error', message: 'المحصل المحدد غير موجود: ' + collectorIds[i] };
    }
  }

  const s = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(s, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  s.getRange(rowIndex, 5).setValue(formatCollectorCell(collectorIds));
  const settingsCtx = loadSettingsContext(ss);
  touchDatabaseInCtx(settingsCtx);
  return { status: 'success' };
}

/**
 * حذف عميل مسدد من قائمة العملاء فقط:
 * - يشترط أن تكون المديونية <= 0 (للمدير والمحصل)
 * - المحصل يمكنه حذف العملاء المعيّنين له فقط
 * - يحتفظ بحركات التحصيل التاريخية في Transactions لضمان دقة إجمالي الشهر وسجل التدقيق
 */
function handleDeleteCustomer(p, session) {
  const customerId = String(p.customerId || '').trim();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const rowIndex = findRowIndex(s, 0, customerId);
  if (rowIndex === -1) return { status: 'error', message: 'العميل غير موجود' };

  const rowVals = s.getRange(rowIndex, 2, 1, 4).getValues()[0];
  const custName = String(rowVals[0] || '');
  const debt = ceilMoney(rowVals[1] || 0);
  const collectorIds = normalizeCollectorIds(rowVals[3]);

  if (session.role !== 'leader' && collectorIds.indexOf(session.userId) === -1) {
    return { status: 'error', code: 'FORBIDDEN', message: 'ليست لديك صلاحية لحذف هذا العميل' };
  }
  if (debt > 0) {
    return { status: 'error', message: 'لا يمكن حذف عميل ما زالت عليه مديونية متبقية (' + debt + ')' };
  }

  s.deleteRow(rowIndex);

  // Record deletion audit marker (hidden from UI ActivityLog; keeps financial history & monthlyCollected intact!)
  const settingsCtx = loadSettingsContext(ss);
  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'delete_customer',
    0,
    session.userId,
    customerId,
    'Archived customer removed: ' + custName,
    txId,
    { id: session.userId, name: session.name },
    { id: customerId, name: custName }
  );

  syncMarketDebtInCtx(ss, settingsCtx);
  touchDatabaseInCtx(settingsCtx);
  return { status: 'success', txId: txId };
}

function handleUpdateCustomerDebt(p, session) {
  const customerId = String(p.customerId || '').trim();
  const newOrigCheck = requirePositiveInt(p.newOriginalAmount, 'أصل الدين الجديد');
  if (newOrigCheck.error) return { status: 'error', message: newOrigCheck.error };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const custIdx = findRowIndex(custSheet, 0, customerId);
  if (custIdx === -1) return { status: 'error', message: 'العميل غير موجود' };

  const rowVals = custSheet.getRange(custIdx, 2, 1, 7).getValues()[0];
  const custName = String(rowVals[0] || '');
  const oldTotal = ceilMoney(rowVals[1] || 0);
  const oldOriginal = ceilMoney(rowVals[2] || 0);
  const lastPayDate = rowVals[6];

  if (lastPayDate !== '' && lastPayDate !== null && lastPayDate !== undefined) {
    return { status: 'error', message: 'عفوًا، لا يمكن تعديل المبلغ بعد البدء في الدفع' };
  }
  if (oldOriginal <= 0) {
    return { status: 'error', message: 'أصل الدين الحالي غير صالح للتعديل التلقائي' };
  }

  const newOriginal = newOrigCheck.value;
  const interestRate = (oldTotal / oldOriginal) - 1;
  const newTotal = newOriginal + ceilMoney(newOriginal * interestRate);

  const originalDiff = oldOriginal - newOriginal; // إذا قل أصل الدين يعود الفرق للخزينة
  const debtDiff = oldTotal - newTotal;

  const settingsCtx = loadSettingsContext(ss);
  const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
  if (currentCash + originalDiff < 0) {
    return { status: 'error', message: 'رصيد الخزينة غير كافٍ لزيادة أصل الدين (المتاح: ' + currentCash + ')' };
  }

  custSheet.getRange(custIdx, 3, 1, 2).setValues([[newTotal, newOriginal]]);

  updateSettingInCtx(settingsCtx, 'CashBalance', originalDiff, true);
  updateSettingInCtx(settingsCtx, 'MarketDebt', -debtDiff, true);

  const txId = allocateTxId(ss, settingsCtx);
  logTransaction(
    ss,
    'adjustment',
    newTotal,
    session.userId,
    customerId,
    'Debt Adjusted: ' + oldTotal + ' -> ' + newTotal + ' (Cash Ref: ' + originalDiff + ')',
    txId,
    { id: session.userId, name: session.name },
    { id: customerId, name: custName }
  );
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', txId: txId, newOriginal: newOriginal, newTotal: newTotal };
}

/**
 * التراجع عن آخر عملية مالية للعميل:
 * - كل مستخدم يتراجع عن عملياته فقط (حتى المدير لا يتراجع عن عملية محصل)
 * - يتخطى السجلات الإدارية (update_name, sys_error, delete_customer)
 * - يدعم collection, topup, full_settlement
 */
function handleUndoTransaction(p, session) {
  const customerId = String(p.customerId || '').trim();
  if (!customerId) return { status: 'error', message: 'معرّف العميل مطلوب' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const txData = txSheet.getDataRange().getValues();
  const custSheet = ss.getSheetByName(SHEET_NAMES.CUSTOMERS);
  const uSheet = ss.getSheetByName(SHEET_NAMES.USERS);

  const nonFinancialTypes = {
    update_name: true,
    sys_error: true,
    delete_customer: true,
    surplus: true,
    add_cash: true
  };

  let txRow = -1;
  for (let i = txData.length - 1; i >= 1; i--) {
    const tType = String(txData[i][1] || '');
    if (nonFinancialTypes[tType]) continue;
    if (extractParenthesizedId(txData[i][5]) === customerId) {
      txRow = i + 1;
      break;
    }
  }

  if (txRow === -1) {
    return { status: 'error', message: 'لا توجد حركات مالية للتراجع عنها لهذا العميل' };
  }

  const row = txData[txRow - 1];
  const txId = String(row[0] || '');
  const txType = String(row[1] || '');
  const txAmt = ceilMoney(row[2] || 0);
  const creatorUserId = extractParenthesizedId(row[4]);
  const txDesc = String(row[6] || '');

  if (p.expectedTxId && String(p.expectedTxId).trim() !== txId) {
    return { status: 'error', message: 'تم تنفيذ تراجع أو حركة أحدث بالفعل، يرجى التحديث' };
  }

  // Strict policy: every user can undo ONLY their own transactions
  if (String(creatorUserId) !== String(session.userId)) {
    return {
      status: 'error',
      code: 'FORBIDDEN',
      message: 'لا يمكنك التراجع إلا عن العمليات التي قمت بتنفيذها بنفسك'
    };
  }

  const custIdx = findRowIndex(custSheet, 0, customerId);
  if (custIdx === -1) return { status: 'error', message: 'العميل غير موجود' };

  const custRow = custSheet.getRange(custIdx, 3, 1, 2).getValues()[0];
  const curDebt = ceilMoney(custRow[0] || 0);
  const curOrig = ceilMoney(custRow[1] || 0);

  const settingsCtx = loadSettingsContext(ss);
  const creatorInfo = lookupUserFromSheet(uSheet, creatorUserId);

  let linkedSurplusRow = -1;
  if (txType === 'collection') {
    const surplusMatch = txDesc.match(/Surplus:\s*(\d+)/);
    const surplusAmt = surplusMatch ? ceilMoney(surplusMatch[1]) : 0;
    const totalToReverse = ceilMoney(txAmt + surplusAmt);

    if (surplusAmt > 0) {
      const compactSurplusId = txId + 'S';
      const legacySurplusId = txId + '_surplus';
      for (let i = txData.length - 1; i >= 1; i--) {
        const candidateId = String(txData[i][0] || '').trim();
        if (candidateId === compactSurplusId || candidateId === legacySurplusId) {
          linkedSurplusRow = i + 1;
          break;
        }
      }
    }

    if (creatorInfo && creatorInfo.role !== 'leader') {
      if (creatorInfo.walletBalance < totalToReverse) {
        return {
          status: 'error',
          message: 'لا يمكن التراجع بعد توريد العهدة للمدير (رصيد العهدة أقل من المبلغ المطلوب عكسه)'
        };
      }
      uSheet.getRange(creatorInfo.rowIndex, 5, 1, 2).setValues([[
        ceilMoney(creatorInfo.walletBalance - totalToReverse),
        Math.max(0, ceilMoney(creatorInfo.monthlyCollected - txAmt))
      ]]);
    } else {
      const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
      if (currentCash < totalToReverse) {
        return {
          status: 'error',
          message: 'لا يمكن التراجع: رصيد الخزينة الحالي (' + currentCash + ') أقل من المبلغ المطلوب عكسه (' + totalToReverse + ')'
        };
      }
      updateSettingInCtx(settingsCtx, 'CashBalance', -totalToReverse, true);
    }

    const restoredDebt = ceilMoney(curDebt + txAmt);
    custSheet.getRange(custIdx, 3).setValue(restoredDebt);
    custSheet.getRange(custIdx, 6).setValue(restoredDebt > 0 ? 'pending' : 'done');
  } else if (txType === 'topup') {
    const m = txDesc.match(/Orig:\s*(-?[\d.]+)/);
    if (!m) {
      return { status: 'error', message: 'تعذّر قراءة أصل مبلغ الزيادة للتراجع بأمان' };
    }
    const origPart = ceilMoney(m[1]);
    const restoredDebt = ceilMoney(curDebt - txAmt);
    const restoredOrig = ceilMoney(curOrig - origPart);
    if (restoredDebt < 0 || restoredOrig < 0) {
      return { status: 'error', message: 'لا يمكن التراجع عن الزيادة بعد سداد جزء منها' };
    }

    custSheet.getRange(custIdx, 3, 1, 2).setValues([[restoredDebt, restoredOrig]]);
    custSheet.getRange(custIdx, 6).setValue(restoredDebt <= 0 ? 'done' : 'pending');
    updateSettingInCtx(settingsCtx, 'CashBalance', origPart, true);
  } else if (txType === 'full_settlement') {
    const m = txDesc.match(/Disc:\s*(-?[\d.]+)/);
    if (!m) {
      return { status: 'error', message: 'تعذّر قراءة تفاصيل الخصم للتراجع بأمان' };
    }
    const discPart = ceilMoney(m[1]);
    const oldDebt = ceilMoney(txAmt + discPart);

    if (creatorInfo && creatorInfo.role !== 'leader') {
      if (creatorInfo.walletBalance < txAmt) {
        return { status: 'error', message: 'لا يمكن التراجع بعد توريد العهدة للمدير' };
      }
      uSheet.getRange(creatorInfo.rowIndex, 5, 1, 2).setValues([[
        ceilMoney(creatorInfo.walletBalance - txAmt),
        Math.max(0, ceilMoney(creatorInfo.monthlyCollected - txAmt))
      ]]);
    } else {
      const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
      if (currentCash < txAmt) {
        return {
          status: 'error',
          message: 'لا يمكن التراجع: رصيد الخزينة الحالي (' + currentCash + ') أقل من المبلغ المستلم (' + txAmt + ')'
        };
      }
      updateSettingInCtx(settingsCtx, 'CashBalance', -txAmt, true);
    }

    custSheet.getRange(custIdx, 3).setValue(oldDebt);
    custSheet.getRange(custIdx, 6).setValue(oldDebt > 0 ? 'pending' : 'done');
  } else {
    return { status: 'error', message: 'لا يمكن التراجع عن هذا النوع من العمليات' };
  }

  // Delete higher row index first so indices do not shift
  if (linkedSurplusRow > txRow) {
    txSheet.deleteRow(linkedSurplusRow);
    txSheet.deleteRow(txRow);
  } else if (linkedSurplusRow > 0) {
    txSheet.deleteRow(txRow);
    txSheet.deleteRow(linkedSurplusRow);
  } else {
    txSheet.deleteRow(txRow);
  }

  // Restore previous payment amount & date from in-memory txData (avoids second full-sheet read inside lock)
  const deletedIdxA = txRow - 1;
  const deletedIdxB = linkedSurplusRow > 0 ? linkedSurplusRow - 1 : -1;
  let prevTxAmt = 0;
  let prevTxDate = '';
  for (let i = txData.length - 1; i >= 1; i--) {
    if (i === deletedIdxA || i === deletedIdxB) continue;
    const r = txData[i];
    const tType = String(r[1] || '');
    if (tType !== 'collection' && tType !== 'full_settlement') continue;
    if (extractParenthesizedId(r[5]) === customerId) {
      prevTxAmt = ceilMoney(r[2] || 0);
      prevTxDate = normalizeDateString(r[3]);
      break;
    }
  }
  custSheet.getRange(custIdx, 7, 1, 2).setValues([[prevTxAmt, prevTxDate]]);

  syncMarketDebtInCtx(ss, settingsCtx);
  touchDatabaseInCtx(settingsCtx);

  return { status: 'success', undoneTxId: txId };
}

// =============================================================================
// Dead Cases Handlers (Coupled with CashBalance per confirmed rule #2)
// =============================================================================

function handleAddDeadIncome(p, session) {
  const amtCheck = requirePositiveInt(p.amount, 'مبلغ الوارد');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const amount = amtCheck.value;
  const desc = sanitizeCellText(p.description || 'وارد لحالات الوفاة');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  const txId = allocateDeadTxId(ss, settingsCtx);
  updateSettingInCtx(settingsCtx, 'DeadBalance', amount, true);
  updateSettingInCtx(settingsCtx, 'CashBalance', amount, true);

  const txSheet = ensureSheet(ss, SHEET_NAMES.DEAD_ACTIONS, ['TransactionID', 'Type', 'Amount', 'Date', 'User', 'Customer', 'Notes']);
  txSheet.appendRow([sanitizeCellText(txId), 'dead_income', amount, getEgyptTime(), sanitizeCellText(session.name + ' (' + session.userId + ')'), '', desc]);

  touchDatabaseInCtx(settingsCtx);
  return { status: 'success', txId: txId };
}

function handleAddDeadCase(p) {
  const name = sanitizeCellText(p.name);
  if (!name) return { status: 'error', message: 'يرجى إدخال اسم الحالة' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  const sheet = ensureSheet(ss, SHEET_NAMES.DEAD, ['ID', 'Name', 'TotalDispensed', 'Status', 'CreatedAt']);
  const newId = allocateSequenceId(ss, settingsCtx, 'D-', 'Seq_Dead', SHEET_NAMES.DEAD, 4);
  sheet.appendRow([newId, name, 0, 'active', getEgyptTime()]);

  touchDatabaseInCtx(settingsCtx);
  return { status: 'success', newId: newId };
}

function handleAddDeadExpense(p, session) {
  const amtCheck = requirePositiveInt(p.amount, 'مبلغ الصرف');
  if (amtCheck.error) return { status: 'error', message: amtCheck.error };
  const amount = amtCheck.value;
  const desc = sanitizeCellText(p.description || 'منصرف حالات وفاة');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  const currentDeadBal = ceilMoney(getSettingFromCtx(settingsCtx, 'DeadBalance'));
  if (amount > currentDeadBal) {
    return { status: 'error', message: 'لا يمكن صرف مبلغ أكبر من الرصيد المتاح لحالات الوفاة (' + currentDeadBal + ')' };
  }
  const currentCash = ceilMoney(getSettingFromCtx(settingsCtx, 'CashBalance'));
  if (amount > currentCash) {
    return { status: 'error', message: 'رصيد الخزينة غير كافٍ لصرف المبلغ (المتاح: ' + currentCash + ')' };
  }

  const txId = allocateDeadTxId(ss, settingsCtx);
  updateSettingInCtx(settingsCtx, 'DeadBalance', -amount, true);
  updateSettingInCtx(settingsCtx, 'DeadSpent', amount, true);
  updateSettingInCtx(settingsCtx, 'CashBalance', -amount, true);

  const txSheet = ensureSheet(ss, SHEET_NAMES.DEAD_ACTIONS, ['TransactionID', 'Type', 'Amount', 'Date', 'User', 'Customer', 'Notes']);
  txSheet.appendRow([sanitizeCellText(txId), 'dead_expense', amount, getEgyptTime(), sanitizeCellText(session.name + ' (' + session.userId + ')'), '', desc]);

  touchDatabaseInCtx(settingsCtx);
  return { status: 'success', txId: txId };
}

// =============================================================================
// Settings / Matrix / Sheet Helpers (Single-Pass Reads)
// =============================================================================

function loadSettingsContext(ss) {
  const sheet = ensureSheet(ss, SHEET_NAMES.SETTINGS, ['Key', 'Value']);
  const data = sheet.getDataRange().getValues();
  const indexMap = {};
  const valueMap = {};
  for (let i = 1; i < data.length; i++) {
    const key = String(data[i][0] || '').trim();
    if (!key) continue;
    indexMap[key] = i + 1;
    valueMap[key] = data[i][1];
  }
  return { sheet: sheet, indexMap: indexMap, valueMap: valueMap };
}

function getSettingFromCtx(ctx, key) {
  return ctx.valueMap[key] !== undefined ? ctx.valueMap[key] : 0;
}

function setSettingInCtx(ctx, key, val) {
  const rowIdx = ctx.indexMap[key];
  ctx.valueMap[key] = val;
  if (rowIdx) {
    ctx.sheet.getRange(rowIdx, 2).setValue(val);
  } else {
    ctx.sheet.appendRow([key, val]);
    ctx.indexMap[key] = ctx.sheet.getLastRow();
  }
}

function updateSettingInCtx(ctx, key, delta, asMoney) {
  const cur = Number(ctx.valueMap[key] || 0);
  const next = asMoney ? ceilMoney(cur + Number(delta)) : (cur + Number(delta));
  setSettingInCtx(ctx, key, next);
  return next;
}

function syncMarketDebtInCtx(ss, settingsCtx) {
  const custData = ss.getSheetByName(SHEET_NAMES.CUSTOMERS).getDataRange().getValues();
  let totalMarketDebt = 0;
  for (let i = 1; i < custData.length; i++) {
    if (!String(custData[i][0] || '').trim()) continue;
    totalMarketDebt += ceilMoney(custData[i][2] || 0);
  }
  totalMarketDebt = ceilMoney(totalMarketDebt);
  setSettingInCtx(settingsCtx, 'MarketDebt', totalMarketDebt);
  return totalMarketDebt;
}

function getMonthlyMapCacheKey(year, month) {
  return 'monthly_map_' + year + '-' + padNumber(month, 2);
}

function invalidateMonthlyMapCache() {
  const nowParts = getCairoDateParts(new Date());
  if (!nowParts) return;
  CacheService.getScriptCache().remove(getMonthlyMapCacheKey(nowParts.year, nowParts.month));
}

function touchDatabaseInCtx(settingsCtx) {
  const ts = Date.now();
  const cache = CacheService.getScriptCache();
  const cachedPrev = cache.get(CACHE_LAST_UPDATE_KEY);
  const prevVersion = cachedPrev !== null ? Number(cachedPrev) : Number(settingsCtx.valueMap['LastUpdate'] || 0);

  setSettingInCtx(settingsCtx, 'LastUpdate', ts);
  cache.put(CACHE_LAST_UPDATE_KEY, String(ts), SESSION_CACHE_TTL_SEC);
  invalidateMonthlyMapCache();
  try {
    const prevCompKey = cache.get(COMP_LAST2_ACTIVE_KEY);
    if (prevCompKey) {
      cache.remove(prevCompKey);
      cache.remove(COMP_LAST2_ACTIVE_KEY);
    }
  } catch (e) {}
  _touchResult = { version: ts, prevVersion: prevVersion };
  return ts;
}

function ensureSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sheet.appendRow(headers);
    }
  }
  return sheet;
}

function ensureHiddenSheet(ss, name, headers) {
  const sheet = ensureSheet(ss, name, headers);
  try {
    if (typeof sheet.hideSheet === 'function' && (typeof sheet.isSheetHidden !== 'function' || !sheet.isSheetHidden())) {
      sheet.hideSheet();
    }
  } catch (err) {
    // Hiding is visual housekeeping; never fail core operations
  }
  return sheet;
}

function padNumber(num, len) {
  let s = String(Math.max(0, Math.floor(Number(num) || 0)));
  while (s.length < len) s = '0' + s;
  return s;
}

function getCairoYearMonthCode() {
  const parts = getCairoDateParts(new Date());
  if (!parts) {
    const now = new Date();
    return String(now.getFullYear()).slice(-2) + padNumber(now.getMonth() + 1, 2);
  }
  return String(parts.year).slice(-2) + padNumber(parts.month, 2);
}

/**
 * Sequential accounting ID generator (MUST be called inside LockService):
 * - Customer:    C-0001       (6 chars)
 * - Transaction: T-YYMM-0001  (11 chars; surplus: T-YYMM-0001S = 12 chars)
 * - Dead case:   D-0001       (6 chars)
 * - Dead action: DA-YYMM-0001 (12 chars)
 */
function allocateSequenceId(ss, settingsCtx, prefix, seqKey, sheetName, padLen) {
  const sheet = ss.getSheetByName(sheetName);
  let seq = Number(settingsCtx.valueMap[seqKey]);
  if (!isFinite(seq) || seq < 0) seq = 0;

  if (seq === 0 && sheet && sheet.getLastRow() >= 2) {
    const vals = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    let maxFound = 0;
    for (let i = 0; i < vals.length; i++) {
      const idStr = String(vals[i][0] || '').trim();
      if (idStr.indexOf(prefix) === 0) {
        const tail = idStr.slice(prefix.length).replace(/S$/, '');
        if (/^\d+$/.test(tail)) {
          const n = parseInt(tail, 10);
          if (n > maxFound) maxFound = n;
        }
      }
    }
    seq = maxFound;
  }

  let next = Math.floor(seq) + 1;
  let candidate = prefix + padNumber(next, padLen);
  if (sheet) {
    while (sheetHasIdInColumn(sheet, 1, candidate)) {
      next++;
      candidate = prefix + padNumber(next, padLen);
    }
  }
  setSettingInCtx(settingsCtx, seqKey, next);
  return candidate;
}

function allocateTxId(ss, settingsCtx) {
  const yyMM = getCairoYearMonthCode();
  return allocateSequenceId(ss, settingsCtx, 'T-' + yyMM + '-', 'Seq_Tx_' + yyMM, SHEET_NAMES.TRANSACTIONS, 4);
}

function allocateDeadTxId(ss, settingsCtx) {
  const yyMM = getCairoYearMonthCode();
  return allocateSequenceId(ss, settingsCtx, 'DA-' + yyMM + '-', 'Seq_DeadTx_' + yyMM, SHEET_NAMES.DEAD_ACTIONS, 4);
}

function logTransaction(ss, type, amount, userId, customerId, desc, requestId, userObj, custObj) {
  const s = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const userEntry = sanitizeCellText(userObj ? (userObj.name + ' (' + userObj.id + ')') : String(userId || ''));
  const custEntry = sanitizeCellText(custObj ? (custObj.name + ' (' + custObj.id + ')') : String(customerId || ''));
  const txId = sanitizeCellText(requestId ? String(requestId).trim() : ('tx_' + Date.now() + '_' + Math.floor(Math.random() * 1000)));
  const safeAmt = type === 'update_name' || type === 'delete_customer' ? 0 : ceilMoney(amount);
  s.appendRow([txId, type, safeAmt, getEgyptTime(), userEntry, custEntry, sanitizeCellText(desc || '')]);
}

function findUserInMatrix(data, idStr) {
  const id = extractId(idStr);
  if (!id) return null;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === id) {
      return {
        id: id,
        name: String(data[i][1] || ''),
        role: normalizeRole(data[i][2]),
        walletBalance: ceilMoney(data[i][4] || 0),
        monthlyCollected: ceilMoney(data[i][5] || 0),
        rowIndex: i + 1
      };
    }
  }
  return null;
}

function lookupUserFromSheet(uSheet, idStr) {
  const d = uSheet.getDataRange().getValues();
  return findUserInMatrix(d, idStr);
}

function findRowIndex(sheet, colZeroBased, targetVal) {
  return findRowByExactValue(sheet, colZeroBased + 1, targetVal);
}

function extractId(val) {
  if (val === null || val === undefined) return null;
  const matches = String(val).match(/\b\d+\b/g);
  return matches && matches.length > 0 ? matches[0].trim() : null;
}

function extractParenthesizedId(val) {
  const str = String(val || '').trim();
  const match = str.match(/\(([^)]+)\)$/);
  return match ? String(match[1]).trim() : str;
}

function normalizeRole(r) {
  const s = String(r || '').trim().toLowerCase();
  return (s === 'leader' || s === 'مدير' || s === 'ادمن' || s === 'مسؤول') ? 'leader' : 'collector';
}

// =============================================================================
// Timezone-Safe Date Helpers (Africa/Cairo with DST)
// =============================================================================

function getEgyptTime() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

function normalizeDateString(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val).trim();
}

function getCairoDateParts(val) {
  if (!val) return null;
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    const formatted = Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
    const p = formatted.split('-');
    return { year: Number(p[0]), month: Number(p[1]), day: Number(p[2]) };
  }
  const s = String(val).trim();
  // Fast direct parse for "YYYY-MM-DD HH:mm:ss" or ISO without timezone shift bugs
  const directMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (directMatch && s.indexOf('Z') === -1 && !/[+-]\d{2}:?\d{2}$/.test(s)) {
    return { year: Number(directMatch[1]), month: Number(directMatch[2]), day: Number(directMatch[3]) };
  }
  const dt = new Date(s.replace(' ', 'T'));
  if (isNaN(dt.getTime())) return null;
  const formatted = Utilities.formatDate(dt, TIMEZONE, 'yyyy-MM-dd');
  const parts = formatted.split('-');
  return { year: Number(parts[0]), month: Number(parts[1]), day: Number(parts[2]) };
}

function parseDateMillis(val) {
  if (!val) return 0;
  if (Object.prototype.toString.call(val) === '[object Date]') {
    const t = val.getTime();
    return isNaN(t) ? 0 : t;
  }
  const s = String(val).trim().replace(' ', 'T');
  const dt = new Date(s);
  return isNaN(dt.getTime()) ? 0 : dt.getTime();
}

// =============================================================================
// Maintenance & Setup
// =============================================================================

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const usersSheet = ensureSheet(ss, SHEET_NAMES.USERS, ['ID', 'Name', 'Role', 'Password', 'WalletBalance', 'MonthlyCollected']);
  ensureSheet(ss, SHEET_NAMES.CUSTOMERS, ['ID', 'Name', 'TotalDebt', 'OriginalAmount', 'CollectorIds', 'Status', 'LastPaymentAmount', 'LastPaymentDate']);
  ensureSheet(ss, SHEET_NAMES.TRANSACTIONS, ['ID', 'Type', 'Amount', 'Date', 'UserId', 'CustomerId', 'Description']);
  ensureSheet(ss, SHEET_NAMES.DEAD, ['ID', 'Name', 'TotalDispensed', 'Status', 'CreatedAt']);
  ensureSheet(ss, SHEET_NAMES.DEAD_ACTIONS, ['TransactionID', 'Type', 'Amount', 'Date', 'User', 'Customer', 'Notes']);
  ensureHiddenSheet(ss, SHEET_NAMES.IDEMPOTENCY, ['RequestID', 'Meta', 'Action', 'CreatedAt']);

  formatUsersPasswordColumn(usersSheet);

  const settingsCtx = loadSettingsContext(ss);
  if (settingsCtx.indexMap['CashBalance'] === undefined) setSettingInCtx(settingsCtx, 'CashBalance', 0);
  if (settingsCtx.indexMap['MarketDebt'] === undefined) setSettingInCtx(settingsCtx, 'MarketDebt', 0);
  if (settingsCtx.indexMap['DeadBalance'] === undefined) setSettingInCtx(settingsCtx, 'DeadBalance', 0);
  if (settingsCtx.indexMap['DeadSpent'] === undefined) setSettingInCtx(settingsCtx, 'DeadSpent', 0);
  if (settingsCtx.indexMap['ManagerName'] === undefined) setSettingInCtx(settingsCtx, 'ManagerName', 'الحاج / محمد صبحي');
  if (settingsCtx.indexMap['LastUpdate'] === undefined) setSettingInCtx(settingsCtx, 'LastUpdate', Date.now());

  return recalibrateStats();
}

function recalibrateStats() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsCtx = loadSettingsContext(ss);
  const totalMarketDebt = syncMarketDebtInCtx(ss, settingsCtx);

  const txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const txData = txSheet.getDataRange().getValues().slice(1);
  const nowParts = getCairoDateParts(new Date());

  const monthlyMap = {};
  for (let i = 0; i < txData.length; i++) {
    const row = txData[i];
    const type = String(row[1] || '');
    if (type !== 'collection' && type !== 'full_settlement') continue;
    const parts = getCairoDateParts(row[3]);
    if (parts && parts.month === nowParts.month && parts.year === nowParts.year) {
      const uid = extractParenthesizedId(row[4]);
      monthlyMap[uid] = ceilMoney((monthlyMap[uid] || 0) + Number(row[2] || 0));
    }
  }

  const userSheet = ss.getSheetByName(SHEET_NAMES.USERS);
  const userData = userSheet.getDataRange().getValues();
  for (let i = 1; i < userData.length; i++) {
    const uid = String(userData[i][0] || '').trim();
    if (!uid) continue;
    userSheet.getRange(i + 1, 6).setValue(ceilMoney(monthlyMap[uid] || 0));
  }

  if (nowParts) {
    CacheService.getScriptCache().put(
      getMonthlyMapCacheKey(nowParts.year, nowParts.month),
      JSON.stringify(monthlyMap),
      SESSION_CACHE_TTL_SEC
    );
  }

  return { status: 'success', message: 'تمت المعايرة بنجاح', totalMarketDebt: totalMarketDebt };
}

function responseJSON(d) {
  return ContentService.createTextOutput(JSON.stringify(d)).setMimeType(ContentService.MimeType.JSON);
}
