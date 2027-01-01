import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_GS_PATH = path.resolve(__dirname, '../backend/Code.gs');
const codeSource = fs.readFileSync(CODE_GS_PATH, 'utf8');

function createMockEnv() {
  const sheets = new Map();
  const cacheStore = new Map();
  const propStore = new Map();
  let lockHeld = false;
  let uuidSeq = 1;

  function makeRange(sheetObj, row, col, numRows = 1, numCols = 1) {
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const srcRow = sheetObj.rows[row - 1 + r] || [];
          const rowOut = [];
          for (let c = 0; c < numCols; c++) {
            rowOut.push(srcRow[col - 1 + c] !== undefined ? srcRow[col - 1 + c] : '');
          }
          out.push(rowOut);
        }
        return out;
      },
      getValue() {
        return this.getValues()[0][0];
      },
      setValues(values) {
        for (let r = 0; r < values.length; r++) {
          const rIdx = row - 1 + r;
          while (sheetObj.rows.length <= rIdx) sheetObj.rows.push([]);
          for (let c = 0; c < values[r].length; c++) {
            sheetObj.rows[rIdx][col - 1 + c] = values[r][c];
          }
        }
      },
      setValue(value) {
        this.setValues([[value]]);
      },
      setWrapStrategy(strategy) {
        sheetObj.wrapStrategies = sheetObj.wrapStrategies || [];
        sheetObj.wrapStrategies.push({ row, col, numRows, numCols, strategy });
      },
      createTextFinder(target) {
        const vals = this.getValues();
        let exact = false;
        return {
          matchEntireCell(v) { exact = !!v; return this; },
          findNext() {
            for (let r = 0; r < vals.length; r++) {
              for (let c = 0; c < vals[r].length; c++) {
                const cell = String(vals[r][c] ?? '');
                if (exact ? cell === target : cell.includes(target)) {
                  return { getRow: () => row + r };
                }
              }
            }
            return null;
          }
        };
      }
    };
  }

  function createSheet(name) {
    const sheetObj = {
      name,
      rows: [],
      hidden: false,
      columnWidths: {},
      appendRow(arr) {
        this.rows.push([...arr]);
      },
      getLastRow() {
        return this.rows.length;
      },
      getLastColumn() {
        return this.rows.reduce((m, r) => Math.max(m, r.length), 0);
      },
      deleteRow(rowOneBased) {
        this.rows.splice(rowOneBased - 1, 1);
      },
      hideSheet() {
        this.hidden = true;
      },
      isSheetHidden() {
        return this.hidden;
      },
      setColumnWidth(colOneBased, width) {
        this.columnWidths[colOneBased] = width;
      },
      getRange(r, c, nr, nc) {
        return makeRange(this, r, c, nr, nc);
      },
      getDataRange() {
        const nr = Math.max(1, this.rows.length);
        const nc = Math.max(1, this.getLastColumn());
        return makeRange(this, 1, 1, nr, nc);
      }
    };
    sheets.set(name, sheetObj);
    return sheetObj;
  }

  const ss = {
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet: (name) => createSheet(name)
  };

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    Date,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    JSON,
    RegExp,
    isFinite,
    isNaN,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      WrapStrategy: { CLIP: 'CLIP', WRAP: 'WRAP', OVERFLOW: 'OVERFLOW' }
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => { cacheStore.set(k, String(v)); },
        remove: (k) => { cacheStore.delete(k); }
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (propStore.has(k) ? propStore.get(k) : null),
        setProperty: (k, v) => { propStore.set(k, String(v)); },
        deleteProperty: (k) => { propStore.delete(k); },
        getProperties: () => Object.fromEntries(propStore.entries())
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { if (lockHeld) throw new Error('busy'); lockHeld = true; },
        tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
        releaseLock: () => { lockHeld = false; }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => {
        const hex = (uuidSeq++).toString(16).padStart(8, '0');
        return `${hex}-${crypto.randomBytes(2).toString('hex')}-4000-8000-${crypto.randomBytes(6).toString('hex')}`;
      },
      computeDigest: (_alg, str) => {
        const buf = crypto.createHash('sha256').update(String(str), 'utf8').digest();
        return Array.from(buf);
      },
      formatDate: (date, tz, pattern) => {
        const d = date instanceof Date ? date : new Date(date);
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: tz || 'Africa/Cairo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        }).formatToParts(d);
        const get = (t) => parts.find(p => p.type === t)?.value || '00';
        const hh = get('hour') === '24' ? '00' : get('hour');
        if (pattern === 'yyyy-MM-dd') return `${get('year')}-${get('month')}-${get('day')}`;
        return `${get('year')}-${get('month')}-${get('day')} ${hh}:${get('minute')}:${get('second')}`;
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => ({
        _text: txt,
        setMimeType() { return this; },
        getContent() { return this._text; }
      })
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(codeSource, sandbox, { filename: 'Code.gs' });

  const call = (payload) => {
    const out = sandbox.doPost({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(out.getContent());
  };

  // Run setup and seed synthetic users (100 leader, 101 collector A, 102 collector B)
  sandbox.setup();
  const usersSheet = sheets.get('Users');
  usersSheet.appendRow(['100', 'مدير اختبار', 'leader', '1234', 0, 0]);
  usersSheet.appendRow(['101', 'محصل أ', 'collector', '2222', 0, 0]);
  usersSheet.appendRow(['102', 'محصل ب', 'collector', '3333', 0, 0]);
  // Starting cash balance 10000
  const settingsSheet = sheets.get('Settings');
  const cbRow = settingsSheet.rows.findIndex(r => r[0] === 'CashBalance');
  settingsSheet.rows[cbRow][1] = 10000;

  return { sandbox, call, sheets, cacheStore, propStore };
}

test('ceilMoney rounds every positive fraction up and avoids float noise', () => {
  const { sandbox } = createMockEnv();
  assert.equal(sandbox.ceilMoney(10), 10);
  assert.equal(sandbox.ceilMoney(10.01), 11);
  assert.equal(sandbox.ceilMoney(10.5), 11);
  assert.equal(sandbox.ceilMoney(100 * 1.14), 114); // IEEE-754 114.00000000000001
  assert.equal(sandbox.ceilMoney(1005 * 0.125), 126); // 125.625 -> 126
  assert.equal(sandbox.ceilMoney(1000 * 0.125), 125);
});

test('auth: hashing, auto-upgrade, rate limiting, no password leak, logout revocation', () => {
  const { sandbox, call, sheets } = createMockEnv();

  // Unauthenticated getData rejected
  const unauth = call({ action: 'getData' });
  assert.equal(unauth.status, 'error');
  assert.equal(unauth.code, 'UNAUTHORIZED');

  // Failed login never writes password to Transactions sheet
  const failRes = call({ action: 'login', id: '100', password: 'SECRET_WRONG_PASS' });
  assert.equal(failRes.status, 'error');
  const txText = JSON.stringify(sheets.get('Transactions').rows);
  assert.equal(txText.includes('SECRET_WRONG_PASS'), false);

  // Batch migration hashes legacy plaintext passwords into compact s2$ Base64 format
  const mig = sandbox.migratePasswordsToHash();
  assert.equal(mig.status, 'success');
  assert.equal(mig.migrated, 3);
  const hashedPass = String(sheets.get('Users').rows[1][3]);
  assert.ok(hashedPass.startsWith('s2$'));
  assert.equal(hashedPass.length, 58);

  // Successful login with hashed password issues token
  const loginOk = call({ action: 'login', id: '100', password: '1234' });
  assert.equal(loginOk.status, 'success');
  assert.ok(loginOk.sessionToken && loginOk.sessionToken.length >= 32);

  // Token works before logout
  const dataOk = call({ action: 'getData', sessionToken: loginOk.sessionToken });
  assert.equal(dataOk.status, 'success');
  assert.equal(JSON.stringify(dataOk).includes('s2$'), false);
  assert.equal(JSON.stringify(dataOk).includes('sha256$'), false);

  // Logout immediately revokes token
  const outRes = call({ action: 'logout', sessionToken: loginOk.sessionToken });
  assert.equal(outRes.status, 'success');
  const afterLogout = call({ action: 'getData', sessionToken: loginOk.sessionToken });
  assert.equal(afterLogout.code, 'UNAUTHORIZED');

  // Rate limiting after 5 failed attempts on user 101
  for (let i = 0; i < 5; i++) {
    call({ action: 'login', id: '101', password: 'bad' });
  }
  const locked = call({ action: 'login', id: '101', password: '2222' });
  assert.equal(locked.code, 'RATE_LIMITED');
});

test('RBAC & data scoping: collector blocked from leader actions and sees only assigned data', () => {
  const { call } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colATok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;
  const colBTok = call({ action: 'login', id: '102', password: '3333' }).sessionToken;

  // Leader adds customer for collector A and another for collector B
  const cA = call({
    action: 'addCustomer', sessionToken: leaderTok, requestId: 'c_A',
    name: 'عميل أ', originalAmount: 1000, interestRate: 0.125, collectorIds: ['101']
  });
  const cB = call({
    action: 'addCustomer', sessionToken: leaderTok, requestId: 'c_B',
    name: 'عميل ب', originalAmount: 1000, interestRate: 0.25, collectorIds: ['102']
  });
  assert.equal(cA.status, 'success');
  assert.equal(cB.status, 'success');
  assert.equal(cA.newId, 'C-0001');
  assert.equal(cB.newId, 'C-0002');

  // Collector A blocked from ALL leader actions
  for (const act of ['addCustomer', 'topUpDebt', 'settle', 'expense', 'addCash', 'resetDaily', 'updateCustomerCollectors', 'fullSettlement', 'updateCustomerDebt', 'getYearExpenses', 'addDeadIncome', 'addDeadExpense', 'addDeadCase']) {
    const r = call({ action: act, sessionToken: colATok, amount: 10, originalAmount: 10, interestRate: 0.1, customerId: cA.newId, collectorId: '101', name: 'x', description: 'x' });
    assert.equal(r.code, 'FORBIDDEN', `Expected FORBIDDEN for collector on ${act}`);
  }

  // Collector A cannot collect from or delete or inspect Collector B's customer
  assert.equal(call({ action: 'collect', sessionToken: colATok, customerId: cB.newId, amount: 100, requestId: 'bad_col' }).code, 'FORBIDDEN');
  assert.equal(call({ action: 'getCustomerTransactions', sessionToken: colATok, customerId: cB.newId }).code, 'FORBIDDEN');
  assert.equal(call({ action: 'updateCustomerName', sessionToken: colATok, customerId: cB.newId, newName: 'hack' }).code, 'FORBIDDEN');

  // Collector A getData is strictly scoped & hides treasury cashBalance/marketDebt
  const dA = call({ action: 'getData', sessionToken: colATok });
  assert.equal(dA.data.customers.length, 1);
  assert.equal(dA.data.customers[0].id, cA.newId);
  assert.equal(dA.data.users.length, 1);
  assert.equal(dA.data.users[0].id, '101');
  assert.equal(dA.data.cashBalance, 0);
  assert.equal(dA.data.marketDebt, 0);

  // Collector B sees only cB
  const dB = call({ action: 'getData', sessionToken: colBTok });
  assert.equal(dB.data.customers.length, 1);
  assert.equal(dB.data.customers[0].id, cB.newId);
});

test('all 14 accounting & policy scenarios reconcile cleanly', () => {
  const { sandbox, call, sheets } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colATok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  // 1. Create customer with fractional amount & interest (1005 @ 12.5% -> 1005 + ceil(125.625) = 1131)
  const add1 = call({
    action: 'addCustomer', sessionToken: leaderTok, requestId: 'cust_1',
    name: '=SUM(1,1) عميل 1', originalAmount: 1005, interestRate: 0.125, collectorIds: ['101']
  });
  assert.equal(add1.status, 'success');
  assert.equal(add1.totalDebt, 1131);
  // Formula injection neutralized
  assert.ok(String(sheets.get('Customers').rows[1][1]).startsWith("'="));

  // 2. Second customer (2000 @ 25% -> 2500)
  const add2 = call({
    action: 'addCustomer', sessionToken: leaderTok, requestId: 'cust_2',
    name: 'عميل 2', originalAmount: 2000, interestRate: 0.25, collectorIds: ['101']
  });
  assert.equal(add2.totalDebt, 2500);

  const c1 = add1.newId;
  const c2 = add2.newId;

  // Reject negative/zero/NaN amounts and zero debt update
  assert.equal(call({ action: 'collect', sessionToken: colATok, customerId: c1, amount: -50 }).status, 'error');
  assert.equal(call({ action: 'expense', sessionToken: leaderTok, amount: 0, description: 'test' }).status, 'error');
  assert.equal(call({ action: 'updateCustomerDebt', sessionToken: leaderTok, customerId: c1, newOriginalAmount: 0 }).status, 'error');

  // 3. Adjust customer 1 before payment (1005 -> 1000 @ ~12.5% => 1000 + ceil(125.37) -> exact rate preserved)
  const updDebt = call({ action: 'updateCustomerDebt', sessionToken: leaderTok, customerId: c1, newOriginalAmount: 1000, requestId: 'adj_1' });
  assert.equal(updDebt.status, 'success');
  assert.equal(Number.isInteger(updDebt.newTotal), true);

  // 4. Top-up customer 1 (500 @ 25% -> +625)
  const top1 = call({ action: 'topUpDebt', sessionToken: leaderTok, customerId: c1, originalAmount: 500, interestRate: 0.25, requestId: 'top_1' });
  assert.equal(top1.addedDebt, 625);

  // 5. Partial collection by Collector A (300)
  const col1 = call({ action: 'collect', sessionToken: colATok, customerId: c1, amount: 300, requestId: 'col_dup_1' });
  assert.equal(col1.status, 'success');

  // 6 & 7. Duplicate requestId rejected as already processed (idempotency inside lock)
  const col1Dup = call({ action: 'collect', sessionToken: colATok, customerId: c1, amount: 300, requestId: 'col_dup_1' });
  assert.equal(col1Dup.isDuplicate, true);
  assert.equal(col1Dup.txId, col1.txId);

  // 8. Update name after collection must NOT block undo!
  assert.equal(call({ action: 'updateCustomerName', sessionToken: colATok, customerId: c1, newName: 'عميل 1 معدل' }).status, 'success');

  // Leader CANNOT undo Collector A's transaction (strict rule #3)
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: c1 }).code, 'FORBIDDEN');

  // Collector A CAN undo their own collection (even after update_name!)
  assert.equal(call({ action: 'undoTransaction', sessionToken: colATok, customerId: c1, expectedTxId: col1.txId }).status, 'success');

  // Redo collection of 300 by Collector A
  assert.equal(call({ action: 'collect', sessionToken: colATok, customerId: c1, amount: 300, requestId: 'col_2' }).status, 'success');

  // Collector A handover validation: cannot handover more than wallet (300)
  assert.equal(call({ action: 'settle', sessionToken: leaderTok, collectorId: '101', amount: 500, requestId: 'hand_bad' }).status, 'error');
  assert.equal(call({ action: 'settle', sessionToken: leaderTok, collectorId: '101', amount: 200, requestId: 'hand_1' }).status, 'success');

  // Undo blocked if wallet (100) < tx amount (300) after handover
  assert.equal(call({ action: 'undoTransaction', sessionToken: colATok, customerId: c1 }).status, 'error');

  // 9. Add cash deposit & expense
  assert.equal(call({ action: 'addCash', sessionToken: leaderTok, amount: 1500, description: 'تمويل', requestId: 'cash_1' }).status, 'success');
  assert.equal(call({ action: 'expense', sessionToken: leaderTok, amount: 400, description: 'مواصلات', requestId: 'exp_1' }).status, 'success');

  // 10. Full collection on customer 2 (2500) by Collector A
  const colFull = call({ action: 'collect', sessionToken: colATok, customerId: c2, amount: 2500, requestId: 'col_full_2' });
  assert.equal(colFull.customerStatus, 'done');

  // resetDaily MUST NOT revert settled/done customer 2 back to pending
  assert.equal(call({ action: 'resetDaily', sessionToken: leaderTok }).status, 'success');
  const afterReset = call({ action: 'getData', sessionToken: leaderTok });
  assert.equal(afterReset.data.customers.find(c => c.id === c2).status, 'done');
  assert.equal(afterReset.data.customers.find(c => c.id === c1).status, 'pending');

  // 11. Collector CANNOT delete customer with remaining debt; CAN delete settled customer 2
  assert.equal(call({ action: 'deleteCustomer', sessionToken: colATok, customerId: c1, requestId: 'del_bad' }).status, 'error');
  assert.equal(call({ action: 'deleteCustomer', sessionToken: colATok, customerId: c2, requestId: 'del_ok' }).status, 'success');

  // 12. Dead cases: expense > deadBalance rejected; income/expense coupled with CashBalance
  assert.equal(call({ action: 'addDeadExpense', sessionToken: leaderTok, amount: 100, description: 'تجاوز' }).status, 'error');
  assert.equal(call({ action: 'addDeadIncome', sessionToken: leaderTok, amount: 700, description: 'تبرع', requestId: 'di_1' }).status, 'success');
  assert.equal(call({ action: 'addDeadExpense', sessionToken: leaderTok, amount: 200, description: 'مساعدة', requestId: 'de_1' }).status, 'success');

  // 13 & 14. Full reconciliation check!
  const finalData = call({ action: 'getData', sessionToken: leaderTok }).data;
  const sumCustomerDebts = finalData.customers.reduce((acc, c) => acc + c.totalDebt, 0);
  assert.equal(finalData.marketDebt, sumCustomerDebts);

  // Collector A monthlyCollected MUST STILL INCLUDE deleted customer 2's 2500 + customer 1's 300 = 2800!
  const colA = finalData.users.find(u => u.id === '101');
  assert.equal(colA.monthlyCollected, 2800);
  // Collector A wallet: 300 - 200 (handover) + 2500 = 2600
  assert.equal(colA.walletBalance, 2600);

  // CashBalance: 10000 - 1000(c1 adjusted) - 2000(c2) - 500(topup) + 200(handover) + 1500(addCash) - 400(exp) + 700(deadIn) - 200(deadExp) = 8300
  assert.equal(finalData.cashBalance, 8300);
  assert.equal(finalData.deadBalance, 500);
  assert.equal(finalData.deadSpent, 200);

  // Recalibrate matches 100%
  const recal = sandbox.recalibrateStats();
  assert.equal(recal.totalMarketDebt, sumCustomerDebts);

  // Delete_customer marker is hidden from UI transactions
  assert.equal(finalData.transactions.some(t => t.type === 'delete_customer'), false);

  // All monetary numbers are whole integers
  for (const c of finalData.customers) {
    assert.equal(Number.isInteger(c.totalDebt), true);
    assert.equal(Number.isInteger(c.originalAmount), true);
  }
  for (const t of finalData.transactions) {
    assert.equal(Number.isInteger(t.amount), true);
  }
});

test('topup undo, fullSettlement + undo, report scoping, and year expenses', () => {
  const { call } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colATok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  const addedCust = call({
    action: 'addCustomer', sessionToken: leaderTok, requestId: 'u_c1',
    name: 'عميل تسوية', originalAmount: 1000, interestRate: 0.25, collectorIds: ['101']
  });
  const uc1 = addedCust.newId;

  // Topup 400 @ 12.5% -> +450 (total 1700, orig 1400, cash 8600)
  const top = call({
    action: 'topUpDebt', sessionToken: leaderTok, customerId: uc1,
    originalAmount: 400, interestRate: 0.125, requestId: 'u_top1'
  });
  assert.equal(top.newTotalDebt, 1700);
  // Undo topup restores total 1250, orig 1000, cash 9000
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: uc1, expectedTxId: top.txId }).status, 'success');
  const afterTopUndo = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(afterTopUndo.customers[0].totalDebt, 1250);
  assert.equal(afterTopUndo.customers[0].originalAmount, 1000);
  assert.equal(afterTopUndo.cashBalance, 9000);

  // Full settlement: reject > debt; accept 1000 (discount 250)
  assert.equal(call({ action: 'fullSettlement', sessionToken: leaderTok, customerId: uc1, amount: 1500, requestId: 'fs_bad' }).status, 'error');
  const fsRes = call({ action: 'fullSettlement', sessionToken: leaderTok, customerId: uc1, amount: 1000, requestId: 'fs_1' });
  assert.equal(fsRes.discount, 250);

  // Undo full settlement restores debt 1250, status pending, cash 9000
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: uc1, expectedTxId: fsRes.txId }).status, 'success');
  const afterFsUndo = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(afterFsUndo.customers[0].totalDebt, 1250);
  assert.equal(afterFsUndo.customers[0].status, 'pending');
  assert.equal(afterFsUndo.cashBalance, 9000);

  // Collector report ignores client collectorId and returns only own customers
  const now = new Date();
  const rep = call({ action: 'getReport', sessionToken: colATok, month: now.getMonth() + 1, year: now.getFullYear(), collectorId: '102' });
  assert.equal(rep.status, 'success');
  assert.equal(rep.data.notPaid.length, 1);
  assert.equal(rep.data.notPaid[0].id, uc1);

  // Leader getYearExpenses returns current year expenses accurately
  call({ action: 'expense', sessionToken: leaderTok, amount: 120, description: 'مصروف اختبار', requestId: 'yexp_1' });
  const ye = call({ action: 'getYearExpenses', sessionToken: leaderTok });
  assert.equal(ye.status, 'success');
  assert.equal(ye.expenses.length, 1);
  assert.equal(ye.expenses[0].amount, 120);
  assert.equal(ye.truncated, false);
});

test('supports 4-digit user and collector IDs (e.g. 1001, 1002) alongside 3-digit IDs', () => {
  const { call, sheets } = createMockEnv();
  const usersSheet = sheets.get('Users');
  usersSheet.appendRow(['1001', 'مدير 4 خانات', 'leader', '9900', 0, 0]);
  usersSheet.appendRow(['1002', 'محصل 4 خانات', 'collector', '8800', 0, 0]);

  const lLogin = call({ action: 'login', id: '1001', password: '9900' });
  const cLogin = call({ action: 'login', id: '1002', password: '8800' });
  assert.equal(lLogin.status, 'success');
  assert.equal(cLogin.status, 'success');
  assert.equal(lLogin.user.id, '1001');
  assert.equal(cLogin.user.id, '1002');

  const added = call({
    action: 'addCustomer',
    sessionToken: lLogin.sessionToken,
    requestId: 'c_4digit',
    name: 'عميل 4 خانات',
    originalAmount: 1000,
    interestRate: 0.125,
    collectorIds: ['1002']
  });
  assert.equal(added.status, 'success');
  assert.equal(added.totalDebt, 1125);

  const cData = call({ action: 'getData', sessionToken: cLogin.sessionToken });
  assert.equal(cData.data.customers.length, 1);
  assert.deepEqual(cData.data.customers[0].collectorIds, ['1002']);

  const colRes = call({
    action: 'collect',
    sessionToken: cLogin.sessionToken,
    customerId: added.newId,
    amount: 200,
    requestId: 'col_4digit'
  });
  assert.equal(colRes.status, 'success');
  assert.equal(colRes.newDebt, 925);
});

test('logTransaction re-sanitizes formula-like names even after Sheets strips leading apostrophe', () => {
  const { call, sheets } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  const added = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'c_formula',
    name: '=SUM(1,1) عميل',
    originalAmount: 1000,
    interestRate: 0.25,
    collectorIds: ['101']
  });

  // Simulate Google Sheets stripping the leading apostrophe when read back
  const custSheet = sheets.get('Customers');
  const rowIdx = custSheet.rows.findIndex(r => r[0] === added.newId);
  assert.equal(custSheet.rows[rowIdx][1], "'=SUM(1,1) عميل");
  custSheet.rows[rowIdx][1] = '=SUM(1,1) عميل';

  const colRes = call({
    action: 'collect',
    sessionToken: colTok,
    customerId: added.newId,
    amount: 200,
    requestId: 'col_formula'
  });
  assert.equal(colRes.status, 'success');

  const txSheet = sheets.get('Transactions');
  const colRow = txSheet.rows.find(r => r[0] === colRes.txId);
  assert.ok(colRow);
  assert.equal(String(colRow[5]).startsWith("'="), true);
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: added.newId }).code, 'FORBIDDEN');
});

test('strict non-negative policy: blocks negative CashBalance, TotalDebt, and partial topup undo', () => {
  const { call, sheets } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  // Starting CashBalance is 10000
  assert.equal(call({ action: 'addCustomer', sessionToken: leaderTok, name: 'تجاوز خزينة', originalAmount: 10001, interestRate: 0.125, collectorIds: ['101'] }).status, 'error');
  assert.equal(call({ action: 'expense', sessionToken: leaderTok, amount: 10001, description: 'مصروف ضخم' }).status, 'error');

  // Create customer with 9000 orig (leaves CashBalance = 1000)
  const nnC1 = call({ action: 'addCustomer', sessionToken: leaderTok, requestId: 'nn_c1', name: 'عميل صفر سالب', originalAmount: 9000, interestRate: 0.1, collectorIds: ['101'] });
  assert.equal(nnC1.status, 'success');
  assert.equal(call({ action: 'topUpDebt', sessionToken: leaderTok, customerId: nnC1.newId, originalAmount: 1001, interestRate: 0.1 }).status, 'error');
  assert.equal(call({ action: 'updateCustomerDebt', sessionToken: leaderTok, customerId: nnC1.newId, newOriginalAmount: 10001 }).status, 'error');
  assert.equal(call({ action: 'expense', sessionToken: leaderTok, amount: 1001, description: 'تجاوز' }).status, 'error');

  // Collector overpayment splits into debtPayment (9900) + surplus (1) — TotalDebt stays 0 (NEVER negative!)
  const overRes = call({ action: 'collect', sessionToken: colTok, customerId: nnC1.newId, amount: 9901, requestId: 'nn_over' });
  assert.equal(overRes.status, 'success');
  assert.equal(overRes.newDebt, 0);
  assert.equal(overRes.paidToDebt, 9900);
  assert.equal(overRes.surplus, 1);
  assert.equal(overRes.customerStatus, 'done');
  // Undo overpayment restores 9900 debt and removes surplus atomically
  assert.equal(call({ action: 'undoTransaction', sessionToken: colTok, customerId: nnC1.newId, expectedTxId: overRes.txId }).status, 'success');
  // Topup 500 (leaves CashBalance = 500, totalDebt = 10450)
  assert.equal(call({ action: 'topUpDebt', sessionToken: leaderTok, customerId: nnC1.newId, originalAmount: 500, interestRate: 0.1, requestId: 'nn_top' }).status, 'success');

  // Exact CashBalance expense / dead expense decoupling guard
  assert.equal(call({ action: 'addDeadIncome', sessionToken: leaderTok, amount: 200, description: 'تبرع', requestId: 'nn_di' }).status, 'success');
  // Simulate manual drift where CashBalance = 100 < DeadBalance = 200
  const settingsRows = sheets.get('Settings').rows;
  const cbIdx = settingsRows.findIndex(r => r[0] === 'CashBalance');
  settingsRows[cbIdx][1] = 100;
  assert.equal(call({ action: 'addDeadExpense', sessionToken: leaderTok, amount: 150, description: 'يتجاوز الخزينة' }).status, 'error');

  // Leader direct collection undo blocked if CashBalance < txAmt
  settingsRows[cbIdx][1] = 500;
  const nnC2 = call({ action: 'addCustomer', sessionToken: leaderTok, requestId: 'nn_c2', name: 'عميل مدير', originalAmount: 400, interestRate: 0, collectorIds: ['100'] });
  assert.equal(nnC2.status, 'success');
  const nnLcol = call({ action: 'collect', sessionToken: leaderTok, customerId: nnC2.newId, amount: 300, requestId: 'nn_lcol' });
  assert.equal(nnLcol.status, 'success');
  assert.equal(call({ action: 'expense', sessionToken: leaderTok, amount: 350, description: 'سحب', requestId: 'nn_drain' }).status, 'success');
  // Now CashBalance = 50 < 300 -> leader undo blocked!
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: nnC2.newId, expectedTxId: nnLcol.txId }).status, 'error');

  // Partial topup undo blocked if restored debt would go negative
  settingsRows[cbIdx][1] = 5000;
  const nnC3 = call({ action: 'addCustomer', sessionToken: leaderTok, requestId: 'nn_c3', name: 'عميل زيادة', originalAmount: 500, interestRate: 0, collectorIds: ['100'] });
  assert.equal(nnC3.status, 'success');
  const nnT3 = call({ action: 'topUpDebt', sessionToken: leaderTok, customerId: nnC3.newId, originalAmount: 500, interestRate: 0, requestId: 'nn_t3' });
  assert.equal(nnT3.status, 'success');
  const custRows = sheets.get('Customers').rows;
  const c3Idx = custRows.findIndex(r => r[0] === nnC3.newId);
  custRows[c3Idx][2] = 300;
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: nnC3.newId, expectedTxId: nnT3.txId }).status, 'error');

  // Verify final balances remain strictly non-negative
  const d = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.ok(d.cashBalance >= 0);
  assert.ok(d.marketDebt >= 0);
  assert.ok(d.deadBalance >= 0);
  for (const c of d.customers) assert.ok(c.totalDebt >= 0);
});

test('overpayment surplus/tip: collector wallet + surplus row, leader treasury + add_cash row, and atomic undo', () => {
  const { call, sandbox, sheets } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  // 1. Collector overpayment on 98 debt (pays 100 -> 98 debt + 2 surplus)
  const spC1 = call({ action: 'addCustomer', sessionToken: leaderTok, requestId: 'sp_c1', name: 'أحمد فائض', originalAmount: 98, interestRate: 0, collectorIds: ['101'] });
  assert.equal(spC1.status, 'success');
  const colRes = call({ action: 'collect', sessionToken: colTok, customerId: spC1.newId, amount: 100, requestId: 'sp_col1' });
  assert.equal(colRes.status, 'success');
  assert.equal(colRes.paidToDebt, 98);
  assert.equal(colRes.surplus, 2);
  assert.equal(colRes.newDebt, 0);
  assert.equal(colRes.customerStatus, 'done');
  assert.equal(colRes.surplusTxId, colRes.txId + 'S');
  assert.ok(colRes.surplusTxId.length <= 12);

  let d = call({ action: 'getData', sessionToken: leaderTok }).data;
  const colUser = d.users.find(u => u.id === '101');
  assert.equal(colUser.walletBalance, 100);
  assert.equal(colUser.monthlyCollected, 98);
  assert.equal(d.marketDebt, 0);
  const surplusTx = d.transactions.find(t => t.id === colRes.surplusTxId);
  assert.ok(surplusTx);
  assert.equal(surplusTx.type, 'surplus');
  assert.equal(surplusTx.amount, 2);
  assert.ok(surplusTx.description.includes('أحمد فائض'));

  // Recalibrate matches monthlyCollected = 98!
  sandbox.recalibrateStats();
  d = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(d.users.find(u => u.id === '101').monthlyCollected, 98);

  // Leader CANNOT undo collector's overpayment
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: spC1.newId }).code, 'FORBIDDEN');

  // Collector undoes overpayment -> deletes BOTH collection & surplus rows!
  assert.equal(call({ action: 'undoTransaction', sessionToken: colTok, customerId: spC1.newId, expectedTxId: colRes.txId }).status, 'success');
  d = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(d.customers.find(c => c.id === spC1.newId).totalDebt, 98);
  assert.equal(d.users.find(u => u.id === '101').walletBalance, 0);
  assert.equal(d.users.find(u => u.id === '101').monthlyCollected, 0);
  assert.equal(d.transactions.some(t => t.id === colRes.surplusTxId), false);

  // 2. Leader overpayment on formula-like name (pays 120 on 98 -> 98 debt + 22 add_cash to treasury!)
  const spC2 = call({ action: 'addCustomer', sessionToken: leaderTok, requestId: 'sp_c2', name: '=SUM(1,1) فائض', originalAmount: 98, interestRate: 0, collectorIds: ['100'] });
  assert.equal(spC2.status, 'success');
  const cashBefore = call({ action: 'getData', sessionToken: leaderTok }).data.cashBalance;
  const lOver = call({ action: 'collect', sessionToken: leaderTok, customerId: spC2.newId, amount: 120, requestId: 'sp_lcol' });
  assert.equal(lOver.status, 'success');
  assert.equal(lOver.paidToDebt, 98);
  assert.equal(lOver.surplus, 22);
  assert.equal(lOver.surplusTxId, lOver.txId + 'S');

  d = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(d.cashBalance, cashBefore + 120);
  const lSurplusTx = d.transactions.find(t => t.id === lOver.surplusTxId);
  assert.ok(lSurplusTx);
  assert.equal(lSurplusTx.type, 'add_cash');
  assert.equal(lSurplusTx.amount, 22);
  assert.ok(lSurplusTx.description.includes('فائض/إكرامية'));
  const rawRow = sheets.get('Transactions').rows.find(r => r[0] === lOver.surplusTxId);
  assert.equal(String(rawRow[5]).startsWith("'="), true);

  // Leader undoes overpayment -> deletes BOTH rows & restores exact cash and debt
  assert.equal(call({ action: 'undoTransaction', sessionToken: leaderTok, customerId: spC2.newId, expectedTxId: lOver.txId }).status, 'success');
  d = call({ action: 'getData', sessionToken: leaderTok }).data;
  assert.equal(d.cashBalance, cashBefore);
  assert.equal(d.customers.find(c => c.id === spC2.newId).totalDebt, 98);
  assert.equal(d.transactions.some(t => t.id === lOver.surplusTxId), false);
});

test('monthly report attributes shared customer payments to actual collector without marking unpaid for partner', () => {
  const { call } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colATok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;
  const colBTok = call({ action: 'login', id: '102', password: '3333' }).sessionToken;

  const shC1 = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'sh_c1',
    name: 'عميل مشترك',
    originalAmount: 1000,
    interestRate: 0,
    collectorIds: ['101', '102']
  });
  assert.equal(shC1.status, 'success');

  // Collector A collects 200; Collector B did NOT collect
  assert.equal(call({
    action: 'collect',
    sessionToken: colATok,
    customerId: shC1.newId,
    amount: 200,
    requestId: 'sh_colA'
  }).status, 'success');

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  const repA = call({ action: 'getReport', sessionToken: colATok, month, year, collectorId: '101' });
  const repB = call({ action: 'getReport', sessionToken: colBTok, month, year, collectorId: '102' });

  assert.equal(repA.data.paid.length, 1);
  assert.equal(repA.data.notPaid.length, 0);
  assert.equal(repA.data.paid[0].collectedByOther, false);
  assert.deepEqual(repA.data.paid[0].collectedBy, ['محصل أ']);

  assert.equal(repB.data.paid.length, 1);
  assert.equal(repB.data.notPaid.length, 0);
  assert.equal(repB.data.paid[0].collectedByOther, true);
  assert.deepEqual(repB.data.paid[0].collectedBy, ['محصل أ']);
});

test('compact s2$ hashing, sha256$ auto-upgrade, sequential accounting IDs (<=12 chars), persistent idempotency, and legacy _surplus undo', () => {
  const { call, sandbox, sheets, cacheStore } = createMockEnv();

  // 1. Setup clips Users password column and hides _Idempotency sheet
  const usersSheet = sheets.get('Users');
  assert.equal(usersSheet.columnWidths[4], 115);
  assert.ok(usersSheet.wrapStrategies.some(w => w.col === 4 && w.strategy === 'CLIP'));
  assert.equal(sheets.get('_Idempotency').hidden, true);

  // 2. Seed legacy 88-char hex sha256$ password for user 100 and confirm auto-upgrade to 58-char s2$ on login
  const legacySalt = '0123456789abcdef';
  const legacyHash = crypto.createHash('sha256').update(legacySalt + ':1234', 'utf8').digest('hex');
  const legacyStored = `sha256$${legacySalt}$${legacyHash}`;
  assert.equal(legacyStored.length, 88);
  usersSheet.rows[1][3] = legacyStored;

  const leaderLogin = call({ action: 'login', id: '100', password: '1234' });
  assert.equal(leaderLogin.status, 'success');
  const upgradedPass = String(usersSheet.rows[1][3]);
  assert.ok(upgradedPass.startsWith('s2$'));
  assert.equal(upgradedPass.length, 58);

  // 3. Batch migration reports alreadyHashed for s2$ and skips legacy hex cleanly
  usersSheet.rows[2][3] = legacyStored;
  const mig = sandbox.migratePasswordsToHash();
  assert.equal(mig.alreadyHashed, 1);
  assert.equal(mig.legacyHexAutoUpgradeOnLogin, 1);
  assert.equal(mig.migrated, 1);

  // 4. Sequential accounting IDs strictly <= 12 chars
  const tok = leaderLogin.sessionToken;
  const c1 = call({ action: 'addCustomer', sessionToken: tok, requestId: 'REQ12345678', name: 'عميل ترقيم', originalAmount: 500, interestRate: 0, collectorIds: ['100'] });
  assert.match(c1.newId, /^C-\d{4,}$/);
  assert.match(c1.txId, /^T-\d{4}-\d{4,}$/);
  assert.ok(c1.newId.length <= 12);
  assert.ok(c1.txId.length <= 12);

  const colOver = call({ action: 'collect', sessionToken: tok, customerId: c1.newId, amount: 525, requestId: 'COLREQ12345' });
  assert.match(colOver.txId, /^T-\d{4}-\d{4,}$/);
  assert.equal(colOver.surplusTxId, colOver.txId + 'S');
  assert.ok(colOver.surplusTxId.length <= 12);

  const dc = call({ action: 'addDeadCase', sessionToken: tok, requestId: 'DC123456789', name: 'حالة اختبار' });
  assert.match(dc.newId, /^D-\d{4,}$/);
  assert.ok(dc.newId.length <= 12);

  const di = call({ action: 'addDeadIncome', sessionToken: tok, requestId: 'DI123456789', amount: 300, description: 'وارد' });
  assert.match(di.txId, /^DA-\d{4}-\d{4,}$/);
  assert.ok(di.txId.length <= 12);

  // 5. Persistent idempotency survives CacheService clear (>6h TTL) and returns exact same IDs without advancing sequence!
  cacheStore.clear();
  const c1Dup = call({ action: 'addCustomer', sessionToken: tok, requestId: 'REQ12345678', name: 'عميل ترقيم', originalAmount: 500, interestRate: 0, collectorIds: ['100'] });
  assert.equal(c1Dup.isDuplicate, true);
  assert.equal(c1Dup.newId, c1.newId);
  assert.equal(c1Dup.txId, c1.txId);

  const colDup = call({ action: 'collect', sessionToken: tok, customerId: c1.newId, amount: 525, requestId: 'COLREQ12345' });
  assert.equal(colDup.isDuplicate, true);
  assert.equal(colDup.txId, colOver.txId);
  assert.equal(colDup.surplusTxId, colOver.surplusTxId);

  // Next distinct customer MUST be C-0002 (no gap/duplicate!)
  const c2 = call({ action: 'addCustomer', sessionToken: tok, requestId: 'REQ99999999', name: 'عميل ثاني', originalAmount: 100, interestRate: 0, collectorIds: ['100'] });
  assert.equal(c2.newId, 'C-0002');

  // 6. Legacy _surplus row undo compatibility
  const txSheet = sheets.get('Transactions');
  const legacyTxId = 'legacy_col_1';
  txSheet.appendRow([legacyTxId, 'collection', 100, '2026-12-31 12:00:00', 'مدير اختبار (100)', 'عميل ثاني (C-0002)', 'Collection (Surplus: 5)']);
  txSheet.appendRow([legacyTxId + '_surplus', 'add_cash', 5, '2026-12-31 12:00:00', 'مدير اختبار (100)', 'عميل ثاني (C-0002)', 'فائض/إكرامية قديم']);
  const custRows = sheets.get('Customers').rows;
  custRows.find(r => r[0] === 'C-0002')[2] = 0;

  const undoLegacy = call({ action: 'undoTransaction', sessionToken: tok, customerId: 'C-0002', expectedTxId: legacyTxId });
  assert.equal(undoLegacy.status, 'success');
  assert.equal(txSheet.rows.some(r => r[0] === legacyTxId + '_surplus'), false);
});

test('monthlyMap cache invalidates on writes and undo restores previous payment from in-memory txData', () => {
  const { call, cacheStore } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  const cust = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'CACHE_C1',
    name: 'عميل كاش',
    originalAmount: 500,
    interestRate: 0,
    collectorIds: ['101'],
  });
  assert.equal(cust.status, 'success');

  const d1 = call({ action: 'getData', sessionToken: leaderTok });
  assert.equal(d1.data.users.find(u => u.id === '101').monthlyCollected, 0);
  const monthlyCacheKeys = [...cacheStore.keys()].filter(k => k.startsWith('monthly_map_'));
  assert.equal(monthlyCacheKeys.length, 1);

  const p1 = call({ action: 'collect', sessionToken: colTok, customerId: cust.newId, amount: 120, requestId: 'CACHE_P1' });
  assert.equal(p1.status, 'success');
  // Write MUST invalidate cached monthlyMap
  assert.equal([...cacheStore.keys()].filter(k => k.startsWith('monthly_map_')).length, 0);

  const p2 = call({ action: 'collect', sessionToken: colTok, customerId: cust.newId, amount: 80, requestId: 'CACHE_P2' });
  assert.equal(p2.status, 'success');

  const d2 = call({ action: 'getData', sessionToken: leaderTok });
  assert.equal(d2.data.users.find(u => u.id === '101').monthlyCollected, 200);
  assert.equal(d2.data.customers.find(c => c.id === cust.newId).lastPaymentAmount, 80);

  // Undo second collection -> must restore previous payment (120) and invalidate monthly cache
  const u2 = call({ action: 'undoTransaction', sessionToken: colTok, customerId: cust.newId, expectedTxId: p2.txId });
  assert.equal(u2.status, 'success');
  assert.equal([...cacheStore.keys()].filter(k => k.startsWith('monthly_map_')).length, 0);

  const d3 = call({ action: 'getData', sessionToken: leaderTok });
  assert.equal(d3.data.users.find(u => u.id === '101').monthlyCollected, 120);
  const restoredCust = d3.data.customers.find(c => c.id === cust.newId);
  assert.equal(restoredCust.lastPaymentAmount, 120);
  assert.equal(restoredCust.totalDebt, 380);
  assert.ok(restoredCust.lastPaymentDate);
});

test('getComprehensiveReport returns accurate last 2 payments, ignores topup/surplus, enforces collector RBAC, and computes fundSummary', () => {
  const { call, sheets } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  // Shared customer assigned to collector 101; leader & collector both collect
  const c1 = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'COMP_C1',
    name: 'عميل تقرير شامل',
    originalAmount: 1000,
    interestRate: 0,
    collectorIds: ['101'],
  });
  assert.equal(c1.status, 'success');

  // Leader-only customer
  const c2 = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'COMP_C2',
    name: 'عميل المدير فقط',
    originalAmount: 500,
    interestRate: 0,
    collectorIds: ['100'],
  });
  assert.equal(c2.status, 'success');

  // Payments + noise (topup) on c1
  assert.equal(call({ action: 'collect', sessionToken: leaderTok, customerId: c1.newId, amount: 150, requestId: 'COMP_P1' }).status, 'success');
  assert.equal(call({ action: 'topUpDebt', sessionToken: leaderTok, customerId: c1.newId, originalAmount: 200, interestRate: 0, requestId: 'COMP_TOP' }).status, 'success');
  assert.equal(call({ action: 'collect', sessionToken: colTok, customerId: c1.newId, amount: 300, requestId: 'COMP_P2' }).status, 'success');
  // Single payment on c2
  assert.equal(call({ action: 'collect', sessionToken: leaderTok, customerId: c2.newId, amount: 100, requestId: 'COMP_P3' }).status, 'success');

  // Dead balance income (coupled with CashBalance)
  assert.equal(call({ action: 'addDeadIncome', sessionToken: leaderTok, amount: 400, description: 'تبرع اختبار', requestId: 'COMP_DI' }).status, 'success');

  // Make timestamps strictly ordered so penultimate selection is deterministic
  const txRows = sheets.get('Transactions').rows;
  let step = 0;
  for (let i = 1; i < txRows.length; i++) {
    txRows[i][3] = `2026-12-0${Math.min(9, ++step)} 10:00:00`;
  }

  // Leader report
  const lRep = call({ action: 'getComprehensiveReport', sessionToken: leaderTok });
  assert.equal(lRep.status, 'success');
  assert.ok(lRep.data.generatedAt);
  const rc1 = lRep.data.customers.find(c => c.id === c1.newId);
  const rc2 = lRep.data.customers.find(c => c.id === c2.newId);
  assert.equal(rc1.lastPaymentAmount, 300);
  assert.equal(rc1.prevPaymentAmount, 150);
  assert.ok(rc1.lastPaymentDate);
  assert.ok(rc1.prevPaymentDate);
  assert.equal(rc2.lastPaymentAmount, 100);
  assert.equal(rc2.prevPaymentAmount, 0);
  assert.equal(rc2.prevPaymentDate, '');

  // Remaining: c1 = 1000 - 150 + 200 - 300 = 750; c2 = 500 - 100 = 400 => 1150
  assert.equal(lRep.data.totalRemaining, 1150);
  // Cash: 10000 - 1000 - 500 + 150 - 200 + 100 + 400 = 8950 (col 101 holds 300 in wallet)
  assert.equal(lRep.data.fundSummary.cashBalance, 8950);
  assert.equal(lRep.data.fundSummary.deadBalance, 400);
  assert.equal(lRep.data.fundSummary.collectorsWalletTotal, 300);
  assert.equal(lRep.data.fundSummary.totalRemaining, 1150);
  assert.equal(lRep.data.fundSummary.totalFundValue, 8950 + 1150);

  // Collector report: sees ONLY c1, accurate penultimate payment (even though leader collected it!), NO fundSummary leak
  const cRep = call({ action: 'getComprehensiveReport', sessionToken: colTok });
  assert.equal(cRep.status, 'success');
  assert.equal(cRep.data.customers.length, 1);
  assert.equal(cRep.data.customers[0].id, c1.newId);
  assert.equal(cRep.data.customers[0].lastPaymentAmount, 300);
  assert.equal(cRep.data.customers[0].prevPaymentAmount, 150);
  assert.equal(cRep.data.totalRemaining, 750);
  assert.equal(cRep.data.fundSummary, null);
});

test('getComprehensiveReport caches compact last-2-payment map by version, shares safely across RBAC, and invalidates on writes', () => {
  const { call, cacheStore } = createMockEnv();
  const leaderTok = call({ action: 'login', id: '100', password: '1234' }).sessionToken;
  const colTok = call({ action: 'login', id: '101', password: '2222' }).sessionToken;

  const c1 = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'CC_C1',
    name: 'عميل كاش تقرير',
    originalAmount: 600,
    interestRate: 0,
    collectorIds: ['101'],
  });
  const c2 = call({
    action: 'addCustomer',
    sessionToken: leaderTok,
    requestId: 'CC_C2',
    name: 'عميل المدير كاش',
    originalAmount: 400,
    interestRate: 0,
    collectorIds: ['100'],
  });
  assert.equal(c1.status, 'success');
  assert.equal(c2.status, 'success');

  assert.equal(call({ action: 'collect', sessionToken: leaderTok, customerId: c1.newId, amount: 100, requestId: 'CC_P1' }).status, 'success');
  assert.equal(call({ action: 'collect', sessionToken: colTok, customerId: c1.newId, amount: 200, requestId: 'CC_P2' }).status, 'success');

  // First call populates comp_last2_v_<version> and active pointer key
  const r1 = call({ action: 'getComprehensiveReport', sessionToken: leaderTok });
  assert.equal(r1.status, 'success');
  assert.ok(typeof r1.data.version === 'number' && r1.data.version > 0);
  const compKeys1 = [...cacheStore.keys()].filter(k => k.startsWith('comp_last2_v_'));
  assert.equal(compKeys1.length, 1);
  assert.equal(compKeys1[0], 'comp_last2_v_' + r1.data.version);
  assert.equal(cacheStore.get('comp_last2_active_key'), compKeys1[0]);

  // Collector reads same cached map with strict RBAC filtering
  const rCol = call({ action: 'getComprehensiveReport', sessionToken: colTok });
  assert.equal(rCol.status, 'success');
  assert.equal(rCol.data.version, r1.data.version);
  assert.equal(rCol.data.customers.length, 1);
  assert.equal(rCol.data.customers[0].id, c1.newId);
  assert.equal(rCol.data.customers[0].lastPaymentAmount, 200);
  assert.equal(rCol.data.customers[0].prevPaymentAmount, 100);
  assert.equal(rCol.data.fundSummary, null);
  assert.equal([...cacheStore.keys()].filter(k => k.startsWith('comp_last2_v_')).length, 1);

  // Any write invalidates cached comprehensive map and pointer key
  const p3 = call({ action: 'collect', sessionToken: colTok, customerId: c1.newId, amount: 50, requestId: 'CC_P3' });
  assert.equal(p3.status, 'success');
  assert.equal([...cacheStore.keys()].filter(k => k.startsWith('comp_last2_v_')).length, 0);
  assert.equal(cacheStore.has('comp_last2_active_key'), false);

  // Subsequent read reflects new version & updated last-2 payments
  const r2 = call({ action: 'getComprehensiveReport', sessionToken: leaderTok });
  assert.equal(r2.status, 'success');
  assert.ok(r2.data.version > r1.data.version);
  const rc1 = r2.data.customers.find(c => c.id === c1.newId);
  assert.equal(rc1.lastPaymentAmount, 50);
  assert.equal(rc1.prevPaymentAmount, 200);
});

