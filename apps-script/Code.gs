/**
 * ADMISSIONS DASHBOARD — server side (Google Apps Script)
 * ---------------------------------------------------------------------------
 * Reads the master admission sheet live (so every new Google Form entry shows
 * up), lets the Dean move students between quotas / courses / branches (every
 * move is written to a log tab), builds reports, and can email daily / weekly
 * summaries.
 *
 * Setup: see README.md. In short — open the master sheet, Extensions → Apps
 * Script, paste Code.gs + Index.html (+ appsscript.json), save, reload the sheet
 * and use the "Admissions Dashboard" menu.
 */

// ───────────────────────────── 1. SETTINGS ─────────────────────────────────
// Everything you may want to change is in this block.
const CONFIG = {
  APP_TITLE: 'Admissions Dashboard',
  INSTITUTION_NAME: '',               // printed on reports, e.g. 'ABC College of Engineering'

  // Where the admissions are. When this script is attached to the master sheet
  // (Extensions → Apps Script) the ID is not needed; it is only a fallback.
  SPREADSHEET_ID: '1z4E_Wer8E1I46HDLPV87rIPRsSrsBxO5',
  SHEET_GID: 490012714,               // the tab from the sheet link (…#gid=490012714)
  SHEET_NAME: '',                     // or give the tab name instead, e.g. 'Form Responses 1'
  HEADER_ROW: 0,                      // 0 = find the header row automatically

  // Columns are found automatically from their headings. If one is picked up
  // wrongly, type the exact heading text here, e.g. quota: 'Type of Admission'.
  COLUMNS: {
    timestamp: '', appNo: '', name: '', course: '', branch: '', quota: '',
    mobile: '', email: '', gender: '', community: '', status: ''
  },

  QUOTA_OPTIONS: ['Merit', 'Management'],          // offered when moving students
  INACTIVE_STATUSES: ['cancel', 'withdraw', 'discontinu', 'reject', 'refund', 'not joined'],

  // Who may move students. Empty = anyone who can open the dashboard.
  EDITORS: [],                        // e.g. ['dean@college.edu', 'office@college.edu']

  SEAT_MATRIX_SHEET: 'Seat Matrix',   // optional tab: Course | Branch | Quota | Intake
  LOG_SHEET: 'Dashboard Movement Log',

  REPORT_EMAILS: [],                  // empty = the account that turns emails on
  REPORT_HOUR: 19,                    // hour (0–23) for the automatic emails
  AUTO_REFRESH_SECONDS: 60            // how often an open dashboard re-checks the sheet
};

// ─────────────────────── 2. COLUMN DETECTION RULES ──────────────────────────
const FIELDS = {
  timestamp: { label: 'Date', aliases: ['timestamp', 'date of admission', 'admission date', 'date of joining', 'joining date', 'admitted on', 'submitted at', 'date'], exclude: ['birth', 'dob', 'payment', 'fee', 'paid', 'cheque'] },
  appNo: { label: 'Application No', aliases: ['application number', 'application no', 'app no', 'admission number', 'admission no', 'enrollment number', 'enrolment number', 'enrollment no', 'register number', 'registration number', 'reg no', 'roll no', 'roll number', 'student id', 'application id', 'tnea application number', 'tnea number'], exclude: ['mobile', 'phone', 'aadhaar', 'aadhar'], relaxed: true },
  quota: { label: 'Quota', aliases: ['quota', 'admission quota', 'admission type', 'type of admission', 'admission category', 'category of admission', 'mode of admission', 'admission mode', 'seat type', 'seat category', 'admitted under', 'admission through', 'admission under'], exclude: [] },
  course: { label: 'Course', aliases: ['course', 'course name', 'course applied', 'course applied for', 'programme', 'program', 'degree'], exclude: ['previous', 'qualifying', 'hsc', 'sslc', '12th', '10th', 'school', 'last studied', 'studied'], relaxed: true },
  branch: { label: 'Branch', aliases: ['branch', 'department', 'dept', 'specialization', 'specialisation', 'discipline', 'stream'], exclude: ['previous', 'qualifying', 'hsc', 'sslc', '12th', '10th', 'school', 'group', 'studied'], relaxed: true },
  name: { label: 'Student Name', aliases: ['student name', 'name of the student', 'name of student', 'students name', 'candidate name', 'name of the candidate', 'applicant name', 'full name', 'name'], exclude: ['father', 'mother', 'parent', 'guardian', 'school', 'college', 'institution', 'board', 'course', 'branch', 'bank', 'referred', 'reference', 'agent', 'staff', 'counsellor', 'counselor', 'user'] },
  mobile: { label: 'Mobile', aliases: ['student mobile number', 'student mobile', 'mobile number', 'mobile no', 'mobile', 'phone number', 'phone no', 'phone', 'contact number', 'contact no', 'whatsapp number', 'whatsapp', 'cell'], exclude: ['father', 'mother', 'parent', 'guardian', 'alternate'], relaxed: true },
  email: { label: 'Email', aliases: ['student email', 'email address', 'email id', 'email', 'e mail', 'mail id'], exclude: ['father', 'mother', 'parent', 'guardian'], relaxed: true },
  gender: { label: 'Gender', aliases: ['gender', 'sex'], exclude: [] },
  community: { label: 'Community', aliases: ['community', 'caste', 'social category', 'reservation category'], exclude: ['certificate', 'sub caste'] },
  status: { label: 'Status', aliases: ['admission status', 'status'], exclude: ['marital', 'payment', 'fee', 'hostel', 'transport'] }
};
const FIELD_ORDER = ['timestamp', 'appNo', 'quota', 'course', 'branch', 'name', 'mobile', 'email', 'gender', 'community', 'status'];

// When a heading gives no clue, look at the values in the column instead.
const VALUE_HINTS = {
  quota: /\b(management|merit|govt|government|counsel+ing|mq|gq|nri|lateral entry)\b/,
  course: /^(b e|be|b tech|btech|m e|me|m tech|mtech|mba|mca|b sc|bsc|m sc|msc|bca|bba|b com|bcom|m com|b arch|barch|diploma|ph d|phd|b pharm|m pharm)\b/,
  branch: /\b(computer|cse|ece|eee|mech|mechanical|civil|information technology|it|electronics|electrical|artificial intelligence|ai|aids|aiml|data science|biomedical|biotechnology|chemical|aeronautical|automobile|cyber security)\b/
};

const LOG_HEADERS = ['Timestamp', 'Changed By', 'Sheet Row', 'Student', 'Application No',
  'From Course', 'From Branch', 'From Quota', 'To Course', 'To Branch', 'To Quota', 'Reason'];

// ─────────────────────────── 3. ENTRY POINTS ───────────────────────────────

/** Web-app entry (Deploy → New deployment → Web app). */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(CONFIG.APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Adds the "Admissions Dashboard" menu to the sheet. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Admissions Dashboard')
    .addItem('Open dashboard', 'openDashboard')
    .addItem('Check column mapping', 'showColumnMapping')
    .addSeparator()
    .addItem('Create Seat Matrix tab', 'createSeatMatrix')
    .addSeparator()
    .addItem('Email today\'s report now', 'emailDailyReport')
    .addItem('Email this week\'s report now', 'emailWeeklyReport')
    .addItem('Turn on automatic daily & weekly emails', 'enableAutoEmails')
    .addItem('Turn off automatic emails', 'disableAutoEmails')
    .addToUi();
}

/** Opens the dashboard as a large dialog inside the sheet (no deployment needed). */
function openDashboard() {
  const html = HtmlService.createHtmlOutputFromFile('Index').setWidth(1360).setHeight(860);
  SpreadsheetApp.getUi().showModalDialog(html, CONFIG.APP_TITLE);
}

// ─────────────────────────── 4. DATA FOR THE PAGE ──────────────────────────

/**
 * Returns everything the dashboard needs as a JSON string.
 * If the page already has the current data (same digest) only a tiny
 * "unchanged" reply is sent.
 */
function getDashboardData(clientDigest) {
  const ctx = getContext_();
  const tz = tz_(ctx.ss);
  const core = {
    headers: ctx.headers,
    map: ctx.map,
    rows: collect_(ctx, tz),
    seats: readSeatMatrix_(ctx.ss),
    log: readLog_(ctx.ss, tz, 500),
    today: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  };
  const body = JSON.stringify(core);
  const digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body, Utilities.Charset.UTF_8));
  if (clientDigest && clientDigest === digest) {
    return JSON.stringify({ unchanged: true, digest: digest });
  }
  const meta = {
    title: CONFIG.APP_TITLE,
    institution: CONFIG.INSTITUTION_NAME,
    spreadsheetName: ctx.ss.getName(),
    spreadsheetUrl: ctx.ss.getUrl(),
    sheetName: ctx.sheet.getName(),
    sheetGid: ctx.sheet.getSheetId(),
    headerRow: ctx.headerIdx + 1,
    timezone: tz,
    quotaOptions: CONFIG.QUOTA_OPTIONS,
    inactiveStatuses: CONFIG.INACTIVE_STATUSES,
    autoRefreshSeconds: CONFIG.AUTO_REFRESH_SECONDS,
    seatSheet: CONFIG.SEAT_MATRIX_SHEET,
    logSheet: CONFIG.LOG_SHEET,
    canEdit: isEditor_(),
    fieldLabels: Object.keys(FIELDS).reduce(function (o, k) { o[k] = FIELDS[k].label; return o; }, {})
  };
  return '{"digest":' + JSON.stringify(digest) + ',"meta":' + JSON.stringify(meta) + ',"core":' + body + '}';
}

// ─────────────────────────── 5. MOVING STUDENTS ────────────────────────────

/**
 * Moves one or more students to a new quota / course / branch.
 * request = { students: [{ r, expect: {name, course, branch, quota} }],
 *             to: { quota?, course?, branch? }, reason }
 * Each row is re-checked against what the dashboard showed, so a row that was
 * changed or shifted in the sheet meanwhile is skipped instead of overwritten.
 */
function moveStudents(requestJson) {
  const req = JSON.parse(requestJson || '{}');
  if (!isEditor_()) {
    throw new Error('You do not have permission to move students. Ask the dashboard owner to add your email to EDITORS in Code.gs.');
  }
  const target = {};
  ['course', 'branch', 'quota'].forEach(function (f) {
    const val = clean_(req.to && req.to[f]);
    if (val) target[f] = val;
  });
  if (!Object.keys(target).length) throw new Error('Choose a new quota, course or branch.');
  const list = Array.isArray(req.students) ? req.students : [];
  if (!list.length) throw new Error('No students were selected.');
  if (list.length > 1000) throw new Error('Please move at most 1000 students at a time.');

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another change is being saved right now. Please try again in a moment.');
  try {
    const ctx = getContext_();
    Object.keys(target).forEach(function (f) {
      if (ctx.map[f] === undefined) throw new Error('No "' + FIELDS[f].label + '" column was found in the sheet, so it cannot be changed.');
    });
    const reason = clean_(req.reason).slice(0, 500);
    const who = currentUser_();
    const now = new Date();
    const moved = [], failed = [], logRows = [];
    const cellsByField = { course: [], branch: [], quota: [] };

    list.forEach(function (s) {
      const r = Number(s.r);
      const exp = s.expect || {};
      if (!(r > ctx.headerIdx + 1 && r <= ctx.display.length)) {
        failed.push({ r: r, name: exp.name || '', error: 'This row no longer exists in the sheet.' });
        return;
      }
      const v = ctx.display[r - 1];
      const cur = {};
      ['name', 'appNo', 'course', 'branch', 'quota'].forEach(function (f) {
        cur[f] = ctx.map[f] !== undefined ? String(v[ctx.map[f]]).trim() : '';
      });
      const changed = ['name', 'course', 'branch', 'quota'].some(function (f) {
        return ctx.map[f] !== undefined && exp[f] !== undefined && !same_(exp[f], cur[f]);
      });
      if (changed) {
        failed.push({ r: r, name: exp.name || cur.name, error: 'This row was changed in the sheet after the dashboard loaded. Refresh and try again.' });
        return;
      }
      const changes = {};
      Object.keys(target).forEach(function (f) { if (!same_(target[f], cur[f])) changes[f] = target[f]; });
      if (!Object.keys(changes).length) {
        failed.push({ r: r, name: cur.name, error: 'Already in the chosen quota / course / branch.' });
        return;
      }
      Object.keys(changes).forEach(function (f) { cellsByField[f].push(colLetter_(ctx.map[f] + 1) + r); });
      const after = Object.assign({}, cur, changes);
      logRows.push([now, who, r, cur.name, cur.appNo, cur.course, cur.branch, cur.quota, after.course, after.branch, after.quota, reason]);
      moved.push({ r: r, name: cur.name });
    });

    // One write per field: every moved student gets the same new value.
    Object.keys(cellsByField).forEach(function (f) {
      if (cellsByField[f].length) ctx.sheet.getRangeList(cellsByField[f]).setValue(target[f]);
    });
    if (logRows.length) appendLog_(ctx.ss, logRows);
    SpreadsheetApp.flush();
    return JSON.stringify({ moved: moved, failed: failed });
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────────── 6. REPORTS ──────────────────────────────────

/**
 * Saves a report built on the page as a new Google Sheet in the user's Drive.
 * report = { title, subtitle, sections: [{ heading, columns, rows, text }] }
 */
function saveReportToSheets(reportJson) {
  const rep = JSON.parse(reportJson || '{}');
  const title = String(rep.title || 'Admission Report').slice(0, 150);
  const out = SpreadsheetApp.create(title);
  const sh = out.getSheets()[0];
  sh.setName('Report');
  let row = 1, width = 1;
  [CONFIG.INSTITUTION_NAME, title, rep.subtitle].filter(Boolean).forEach(function (line) {
    const cell = sh.getRange(row++, 1).setValue(String(line));
    if (line === title) cell.setFontWeight('bold').setFontSize(14);
  });
  row++;
  (rep.sections || []).forEach(function (sec) {
    const cols = (sec.columns || []).map(String);
    const rows = (sec.rows || []).map(function (r) { return r.map(function (c) { return c == null ? '' : c; }); });
    const w = Math.max(cols.length, rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0), 1);
    width = Math.max(width, w);
    sh.getRange(row++, 1).setValue(String(sec.heading || '')).setFontWeight('bold').setFontSize(12);
    const data = [cols].concat(rows).map(function (r) { const x = r.slice(); while (x.length < w) x.push(''); return x; });
    const range = sh.getRange(row, 1, data.length, w);
    if (sec.text) range.setNumberFormat('@');
    range.setValues(data);
    sh.getRange(row, 1, 1, w).setFontWeight('bold').setBackground('#f1f1f1');
    if (sec.totalRow) sh.getRange(row + data.length - 1, 1, 1, w).setFontWeight('bold');
    row += data.length + 1;
  });
  sh.autoResizeColumns(1, width);
  const id = out.getId();
  return JSON.stringify({
    url: out.getUrl(),
    pdfUrl: 'https://docs.google.com/spreadsheets/d/' + id + '/export?format=pdf&portrait=false&fitw=true&gridlines=false&gid=' + sh.getSheetId()
  });
}

function emailDailyReport() { emailReport_('day'); }
function emailWeeklyReport() { emailReport_('week'); }

function enableAutoEmails() {
  removeReportTriggers_();
  ScriptApp.newTrigger('emailDailyReport').timeBased().everyDays(1).atHour(CONFIG.REPORT_HOUR).create();
  ScriptApp.newTrigger('emailWeeklyReport').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(CONFIG.REPORT_HOUR).create();
  alert_('Automatic reports are on.\n\n• Daily report: every day around ' + CONFIG.REPORT_HOUR + ':00\n• Weekly report: every Saturday around ' + CONFIG.REPORT_HOUR + ':00\n\nThey go to: ' + reportRecipients_());
}

function disableAutoEmails() {
  const n = removeReportTriggers_();
  alert_(n ? 'Automatic report emails are turned off.' : 'Automatic report emails were not turned on.');
}

// ───────────────────────────── 7. SETUP HELPERS ────────────────────────────

/** Menu: shows which sheet column was matched to which dashboard field. */
function showColumnMapping() {
  const ctx = getContext_();
  const lines = FIELD_ORDER.map(function (f) {
    const i = ctx.map[f];
    return '• ' + FIELDS[f].label + ': ' + (i === undefined ? '— not found —' : '"' + ctx.headers[i] + '" (column ' + colLetter_(i + 1) + ')');
  });
  alert_('Tab: "' + ctx.sheet.getName() + '"   Header row: ' + (ctx.headerIdx + 1) + '\n\n' + lines.join('\n') +
    '\n\nIf something is wrong, type the exact heading in CONFIG.COLUMNS at the top of Code.gs.');
}

/** Menu: creates a Seat Matrix tab pre-filled with every course / branch / quota. */
function createSeatMatrix() {
  const ctx = getContext_();
  if (ctx.ss.getSheetByName(CONFIG.SEAT_MATRIX_SHEET)) {
    alert_('A "' + CONFIG.SEAT_MATRIX_SHEET + '" tab already exists. Fill in the Intake column there.');
    return;
  }
  const tz = tz_(ctx.ss);
  const combos = {}, quotas = {};
  collect_(ctx, tz).forEach(function (x) {
    const c = pick_(ctx, x.v, 'course'), b = pick_(ctx, x.v, 'branch'), q = pick_(ctx, x.v, 'quota');
    const k = normVal_(c) + '|' + normVal_(b);
    if (!combos[k] && (c || b)) combos[k] = [c, b];
    if (q && !quotas[normVal_(q)]) quotas[normVal_(q)] = q;
  });
  let qList = Object.keys(quotas).map(function (k) { return quotas[k]; }).sort();
  if (!qList.length) qList = CONFIG.QUOTA_OPTIONS.slice();
  const rows = [];
  Object.keys(combos).sort().forEach(function (k) {
    qList.forEach(function (q) { rows.push([combos[k][0], combos[k][1], q, '']); });
  });
  const sh = ctx.ss.insertSheet(CONFIG.SEAT_MATRIX_SHEET, ctx.ss.getSheets().length);
  sh.getRange(1, 1, 1, 4).setValues([['Course', 'Branch', 'Quota', 'Intake']]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, 4);
  alert_('Created the "' + CONFIG.SEAT_MATRIX_SHEET + '" tab with ' + rows.length + ' rows.\n\nType the number of sanctioned seats in the Intake column. ' +
    'To give one total for a branch instead of per quota, leave Quota empty on that row. The dashboard will then show seats filled and vacancies.');
}

// ───────────────────────────── 8. INTERNALS ────────────────────────────────

function getSpreadsheet_() {
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (ss) return ss;
  if (!CONFIG.SPREADSHEET_ID) throw new Error('Set SPREADSHEET_ID in Code.gs, or attach this script to the master sheet (Extensions → Apps Script).');
  try {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  } catch (e) {
    throw new Error('Could not open the master sheet (' + e.message + '). If it is an Excel (.xlsx) file, open it and choose File → Save as Google Sheets, then add this script to the new copy.');
  }
}

function getSourceSheet_(ss) {
  if (CONFIG.SHEET_NAME) {
    const named = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (named) return named;
    throw new Error('No tab called "' + CONFIG.SHEET_NAME + '" was found. Check SHEET_NAME in Code.gs.');
  }
  const sheets = ss.getSheets();
  if (CONFIG.SHEET_GID !== '' && CONFIG.SHEET_GID !== null && CONFIG.SHEET_GID !== undefined) {
    const byGid = sheets.filter(function (s) { return String(s.getSheetId()) === String(CONFIG.SHEET_GID); })[0];
    if (byGid) return byGid;
  }
  // Fallback: the tab whose headings look most like an admission register.
  const skip = [CONFIG.LOG_SHEET, CONFIG.SEAT_MATRIX_SHEET].map(function (n) { return n.toLowerCase(); });
  let best = null, bestScore = -1;
  sheets.forEach(function (s) {
    if (skip.indexOf(s.getName().toLowerCase()) >= 0) return;
    const rows = Math.min(s.getLastRow(), 15), cols = s.getLastColumn();
    if (rows < 1 || cols < 1) return;
    const vals = s.getRange(1, 1, rows, cols).getDisplayValues();
    const score = vals.reduce(function (m, r) { return Math.max(m, Object.keys(detectByHeaders_(r)).length); }, 0);
    if (score > bestScore) { best = s; bestScore = score; }
  });
  return best || sheets[0];
}

function getContext_() {
  const ss = getSpreadsheet_();
  const sheet = getSourceSheet_(ss);
  const lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) {
    return { ss: ss, sheet: sheet, headers: [], map: {}, headerIdx: 0, display: [] };
  }
  const display = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const headerIdx = findHeaderRow_(display);
  const headers = display[headerIdx].map(function (h) { return String(h).trim(); });
  const map = detectColumns_(headers, display.slice(headerIdx + 1));
  return { ss: ss, sheet: sheet, headers: headers, map: map, headerIdx: headerIdx, display: display };
}

/** Every non-blank data row as { r: sheet row, t: millis, d: 'yyyy-MM-dd', v: [cell text…] }. */
function collect_(ctx, tz) {
  const out = [];
  if (!ctx.display.length) return out;
  const tsCol = ctx.map.timestamp;
  const first = ctx.headerIdx + 1;
  const n = ctx.display.length - first;
  const rawTs = (tsCol !== undefined && n > 0) ? ctx.sheet.getRange(first + 1, tsCol + 1, n, 1).getValues() : null;
  for (let i = first; i < ctx.display.length; i++) {
    const v = ctx.display[i];
    if (!v.some(function (c) { return String(c).trim() !== ''; })) continue;
    let t = 0, d = '';
    if (rawTs) {
      const dt = toDate_(rawTs[i - first][0], v[tsCol]);
      if (dt) { t = dt.getTime(); d = Utilities.formatDate(dt, tz, 'yyyy-MM-dd'); }
    }
    out.push({ r: i + 1, t: t, d: d, v: v });
  }
  return out;
}

function findHeaderRow_(values) {
  if (CONFIG.HEADER_ROW > 0) return Math.min(CONFIG.HEADER_ROW, values.length) - 1;
  let best = 0, bestScore = -1;
  const limit = Math.min(values.length, 15);
  for (let i = 0; i < limit; i++) {
    const score = Object.keys(detectByHeaders_(values[i])).length;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}

function detectColumns_(headers, dataRows) {
  const map = detectByHeaders_(headers);
  // Value-based fallback for the three columns the dashboard depends on.
  ['quota', 'course', 'branch'].forEach(function (f) {
    if (map[f] !== undefined || !dataRows || !dataRows.length) return;
    const used = {};
    Object.keys(map).forEach(function (k) { used[map[k]] = true; });
    let best = -1, bestRatio = 0.5;
    for (let c = 0; c < headers.length; c++) {
      if (used[c]) continue;
      let seen = 0, hit = 0;
      for (let r = 0; r < dataRows.length && seen < 300; r++) {
        const val = normHeader_(dataRows[r][c]);
        if (!val) continue;
        seen++;
        if (VALUE_HINTS[f].test(val)) hit++;
      }
      if (seen >= 3 && hit / seen > bestRatio) { best = c; bestRatio = hit / seen; }
    }
    if (best >= 0) map[f] = best;
  });
  return map;
}

function detectByHeaders_(headers) {
  const norm = headers.map(normHeader_);
  const map = {}, used = {};
  Object.keys(CONFIG.COLUMNS).forEach(function (f) {
    const want = CONFIG.COLUMNS[f];
    if (!want || !FIELDS[f]) return;
    const i = norm.indexOf(normHeader_(want));
    if (i >= 0) { map[f] = i; used[i] = true; }
  });
  const passes = [
    function (h, a) { return h === a; },
    function (h, a, def) { return hasWords_(h, a) && !excluded_(h, def); },
    function (h, a, def) { return def.relaxed && hasWords_(h, a) && !excluded_(h, { exclude: ['father', 'mother', 'parent', 'guardian'] }); }
  ];
  passes.forEach(function (test) {
    FIELD_ORDER.forEach(function (key) {
      if (map[key] !== undefined) return;
      const def = FIELDS[key];
      for (let a = 0; a < def.aliases.length; a++) {
        for (let i = 0; i < norm.length; i++) {
          if (used[i] || !norm[i]) continue;
          if (test(norm[i], def.aliases[a], def)) { map[key] = i; used[i] = true; return; }
        }
      }
    });
  });
  return map;
}

function normHeader_(s) {
  return String(s == null ? '' : s).toLowerCase()
    .replace(/['’`]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function hasWords_(h, a) { return (' ' + h + ' ').indexOf(' ' + a + ' ') >= 0; }
function excluded_(h, def) { return (def.exclude || []).some(function (x) { return h.indexOf(x) >= 0; }); }
function normVal_(s) { return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase(); }
function same_(a, b) { return normVal_(a) === normVal_(b); }
function clean_(s) { return String(s == null ? '' : s).trim().replace(/\s+/g, ' '); }
function pick_(ctx, v, f) { return ctx.map[f] !== undefined ? String(v[ctx.map[f]]).trim() : ''; }
function tz_(ss) { return ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || 'Asia/Kolkata'; }

function isActive_(status) {
  const s = normVal_(status);
  return !s || !CONFIG.INACTIVE_STATUSES.some(function (x) { return s.indexOf(String(x).toLowerCase()) >= 0; });
}

function toDate_(raw, display) {
  if (raw instanceof Date && !isNaN(raw.getTime())) return raw;
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {          // a date serial without date formatting
    return new Date(Math.round((raw - 25569) * 86400000));
  }
  return parseDateText_(String(display || raw || ''));
}

/** Understands dd/mm/yyyy (Indian order), yyyy-mm-dd and "28 Nov 2026" style text. */
function parseDateText_(s) {
  s = s.trim();
  if (!s) return null;
  const mk = function (y, mo, d, h, mi, se, ap) {
    let hh = Number(h || 0);
    if (ap) { ap = ap.toLowerCase(); if (ap === 'pm' && hh < 12) hh += 12; if (ap === 'am' && hh === 12) hh = 0; }
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, d, hh, Number(mi || 0), Number(se || 0));
    return (dt.getMonth() === mo - 1) ? dt : null;
  };
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return mk(+m[1], +m[2], +m[3], m[4], m[5], m[6]);
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i);
  if (m) {
    let a = +m[1], b = +m[2];
    if (b > 12 && a <= 12) { const t = a; a = b; b = t; }                // clearly month-first
    return mk(+m[3], b, a, m[4], m[5], m[6], m[7]);
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = s.match(/^(\d{1,2})[\s\-]+([A-Za-z]{3,})[\s\-,]+(\d{2,4})/);
  if (m && months.indexOf(m[2].slice(0, 3).toLowerCase()) >= 0) return mk(+m[3], months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function readSeatMatrix_(ss) {
  const sh = ss.getSheetByName(CONFIG.SEAT_MATRIX_SHEET);
  if (!sh || sh.getLastRow() < 2 || sh.getLastColumn() < 1) return null;
  const vals = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  const h = vals[0].map(normHeader_);
  const find = function (names) {
    for (let i = 0; i < h.length; i++) { if (names.some(function (n) { return hasWords_(h[i], n); })) return i; }
    return -1;
  };
  const ci = find(['course', 'programme', 'program', 'degree']);
  const bi = find(['branch', 'department', 'specialization', 'specialisation']);
  const qi = find(['quota', 'category', 'seat type']);
  const ii = find(['intake', 'seats', 'capacity', 'sanctioned']);
  if (ii < 0) return null;
  return vals.slice(1).map(function (r) {
    return {
      course: ci >= 0 ? String(r[ci]).trim() : '',
      branch: bi >= 0 ? String(r[bi]).trim() : '',
      quota: qi >= 0 ? String(r[qi]).trim() : '',
      intake: Number(String(r[ii]).replace(/[^0-9.]/g, '')) || 0
    };
  }).filter(function (x) { return x.intake > 0 && (x.course || x.branch); });
}

function getLogSheet_(ss) {
  let sh = ss.getSheetByName(CONFIG.LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.LOG_SHEET, ss.getSheets().length);
    sh.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function appendLog_(ss, rows) {
  const sh = getLogSheet_(ss);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, LOG_HEADERS.length).setValues(rows);
}

function readLog_(ss, tz, limit) {
  const sh = ss.getSheetByName(CONFIG.LOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const n = Math.min(limit, sh.getLastRow() - 1);
  const vals = sh.getRange(sh.getLastRow() - n + 1, 1, n, LOG_HEADERS.length).getValues();
  return vals.reverse().map(function (x) {
    const when = x[0] instanceof Date ? x[0] : null;
    return {
      t: when ? when.getTime() : 0,
      when: when ? Utilities.formatDate(when, tz, 'dd MMM yyyy, hh:mm a') : String(x[0]),
      by: String(x[1]), r: Number(x[2]) || 0, name: String(x[3]), appNo: String(x[4]),
      from: [String(x[5]), String(x[6]), String(x[7])],
      to: [String(x[8]), String(x[9]), String(x[10])],
      reason: String(x[11])
    };
  });
}

function currentUser_() {
  let e = '';
  try { e = Session.getActiveUser().getEmail(); } catch (x) { e = ''; }
  if (!e) { try { e = Session.getEffectiveUser().getEmail(); } catch (x) { e = ''; } }
  return e || 'unknown';
}

function isEditor_() {
  if (!CONFIG.EDITORS || !CONFIG.EDITORS.length) return true;
  let e = '';
  try { e = Session.getActiveUser().getEmail().toLowerCase(); } catch (x) { e = ''; }
  return !!e && CONFIG.EDITORS.map(function (x) { return String(x).toLowerCase().trim(); }).indexOf(e) >= 0;
}

function colLetter_(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function alert_(msg) {
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

// ─────────────────────────── 9. EMAIL REPORTS ──────────────────────────────

function reportRecipients_() {
  if (CONFIG.REPORT_EMAILS && CONFIG.REPORT_EMAILS.length) return CONFIG.REPORT_EMAILS.join(',');
  return Session.getEffectiveUser().getEmail();
}

function removeReportTriggers_() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'emailDailyReport' || fn === 'emailWeeklyReport') { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

function dayKeyAdd_(key, days) {
  const p = key.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
  return d.toISOString().slice(0, 10);
}
function mondayKey_(key) {
  const p = key.split('-').map(Number);
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  return dayKeyAdd_(key, -((dow + 6) % 7));
}
function fmtKey_(key) {
  const p = key.split('-').map(Number);
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return p[2] + ' ' + m[p[1] - 1] + ' ' + p[0];
}
function escHtml_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function summarize_(period) {
  const ctx = getContext_();
  const tz = tz_(ctx.ss);
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const from = period === 'week' ? mondayKey_(today) : today;
  const canon = {};
  const label = function (f, raw) {
    const k = f + ':' + normVal_(raw);
    if (!canon[k]) canon[k] = raw;
    return canon[k];
  };
  const quotas = {}, byCourse = {}, byBranch = {};
  let total = 0;
  collect_(ctx, tz).forEach(function (x) {
    if (!x.d || x.d < from || x.d > today) return;
    if (!isActive_(pick_(ctx, x.v, 'status'))) return;
    const q = label('q', pick_(ctx, x.v, 'quota') || 'Not specified');
    const c = label('c', pick_(ctx, x.v, 'course') || 'Not specified');
    const b = label('b', pick_(ctx, x.v, 'branch') || '—');
    total++;
    quotas[q] = (quotas[q] || 0) + 1;
    const bump = function (store, key, extra) {
      if (!store[key]) store[key] = Object.assign({ total: 0, q: {} }, extra);
      store[key].total++;
      store[key].q[q] = (store[key].q[q] || 0) + 1;
    };
    bump(byCourse, c, { course: c });
    bump(byBranch, c + '\u0001' + b, { course: c, branch: b });
  });
  return { from: from, to: today, total: total, quotas: quotas, byCourse: byCourse, byBranch: byBranch, ss: ctx.ss };
}

function emailReport_(period) {
  const s = summarize_(period);
  const qNames = Object.keys(s.quotas).sort();
  const range = s.from === s.to ? fmtKey_(s.to) : fmtKey_(s.from) + ' – ' + fmtKey_(s.to);
  const kind = period === 'week' ? 'Weekly' : 'Daily';
  const cell = 'padding:6px 10px;border-bottom:1px solid #e7e7e7;';
  const num = cell + 'text-align:right;';
  const table = function (rows, withBranch) {
    let h = '<table style="border-collapse:collapse;font:13px Arial,sans-serif;margin:8px 0 20px">';
    h += '<tr style="background:#f3f3f3"><th style="' + cell + 'text-align:left">Course</th>' + (withBranch ? '<th style="' + cell + 'text-align:left">Branch</th>' : '');
    qNames.forEach(function (q) { h += '<th style="' + num + '">' + escHtml_(q) + '</th>'; });
    h += '<th style="' + num + '">Total</th></tr>';
    rows.forEach(function (r) {
      h += '<tr><td style="' + cell + '">' + escHtml_(r.course) + '</td>' + (withBranch ? '<td style="' + cell + '">' + escHtml_(r.branch) + '</td>' : '');
      qNames.forEach(function (q) { h += '<td style="' + num + '">' + (r.q[q] || 0) + '</td>'; });
      h += '<td style="' + num + 'font-weight:bold">' + r.total + '</td></tr>';
    });
    return h + '</table>';
  };
  const values = function (o) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b.total - a.total; }); };
  let html = '<div style="font:14px Arial,sans-serif;color:#191919">';
  if (CONFIG.INSTITUTION_NAME) html += '<div style="color:#666;font-size:12px;text-transform:uppercase">' + escHtml_(CONFIG.INSTITUTION_NAME) + '</div>';
  html += '<h2 style="margin:4px 0">' + kind + ' admission report</h2><div style="color:#666">' + escHtml_(range) + '</div>';
  html += '<p style="font-size:28px;font-weight:bold;margin:14px 0 4px">' + s.total + ' admitted</p>';
  html += '<p style="color:#444;margin:0 0 16px">' + qNames.map(function (q) { return escHtml_(q) + ': <b>' + s.quotas[q] + '</b>'; }).join(' &nbsp;·&nbsp; ') + '</p>';
  if (s.total) {
    html += '<h3 style="margin:16px 0 0">Course-wise</h3>' + table(values(s.byCourse), false);
    html += '<h3 style="margin:16px 0 0">Branch-wise</h3>' + table(values(s.byBranch), true);
  } else {
    html += '<p>No admissions were recorded in this period.</p>';
  }
  html += '<p style="color:#666;font-size:12px">Source: <a href="' + s.ss.getUrl() + '">' + escHtml_(s.ss.getName()) + '</a></p></div>';
  const to = reportRecipients_();
  MailApp.sendEmail({ to: to, subject: kind + ' admission report — ' + range + ': ' + s.total + ' admitted', htmlBody: html, name: CONFIG.APP_TITLE });
  try { s.ss.toast('Report emailed to ' + to, CONFIG.APP_TITLE, 5); } catch (e) { /* running from a trigger */ }
}
