/**
 * ADMISSIONS DASHBOARD — server side (Google Apps Script)
 * ---------------------------------------------------------------------------
 * One dashboard for three Google Sheets:
 *   1. ADMISSIONS — the master sheet this script is attached to. Its data comes
 *      from the college AMS (ERP): imported from an AMS export with the
 *      dashboard's "Import from AMS" button, or pasted in. The dashboard never
 *      edits the AMS data itself. Moves / assignments (quota, course, branch)
 *      are kept in a separate "Dashboard Assignments" tab and applied on top,
 *      so a new AMS import never wipes them; each one is listed as "waiting for
 *      AMS" until the AMS shows the same value, then it clears by itself.
 *   2. ENQUIRIES  — a separate sheet for phone / walk-in enquiries. The menu
 *      creates and formats it; the dashboard adds enquiries and follow-ups.
 *   3. PAYMENTS   — the accounts office's sheet with advance / fee payments.
 *      Read only, so "Viewer" access is enough.
 *
 * Setup: see README.md. In short — open the master Google Sheet, Extensions →
 * Apps Script, paste Code.gs + Index.html (+ appsscript.json), save, reload the
 * sheet and use the "Admissions Dashboard" menu.
 */

// ───────────────────────────── 1. SETTINGS ─────────────────────────────────
// Everything you may want to change is in this block. The Enquiries and
// Payments links are filled in for you by the menu, so you rarely need to
// touch this.
const CONFIG = {
  APP_TITLE: 'Admissions Dashboard',
  INSTITUTION_NAME: '',               // printed on reports, e.g. 'ABC College of Engineering'
  WEB_APP_URL: '',                    // optional: the web page link, if the menu can't find it by itself

  // ── Admissions (the sheet this script is attached to) ──
  SPREADSHEET_ID: '',                 // only needed if the script is NOT attached to the master sheet
  SHEET_GID: 490012714,               // the admissions tab from the old link (…#gid=490012714)
  SHEET_NAME: '',                     // or give the tab name instead, e.g. 'Admissions'
  ADMISSION_TABS: [],                 // several tabs? e.g. ['Master', 'Form Responses 1'] (or use the menu)
  HEADER_ROW: 0,                      // 0 = find the header row automatically
  // Columns are found automatically from their headings. If one is picked up
  // wrongly, type the exact heading text here, e.g. quota: 'Type of Admission'.
  COLUMNS: {
    timestamp: '', appNo: '', name: '', course: '', branch: '', quota: '',
    mobile: '', email: '', gender: '', community: '', status: ''
  },
  QUOTA_OPTIONS: ['Merit', 'Management'],          // offered when moving students
  INACTIVE_STATUSES: ['cancel', 'withdraw', 'discontinu', 'reject', 'refund', 'not joined'],
  EDITORS: [],                        // who may move students; empty = anyone who can open the dashboard
  SEAT_MATRIX_SHEET: 'Seat Matrix',   // optional tab: Course | Branch | Quota | Intake
  LOG_SHEET: 'Dashboard Movement Log',

  // ── AMS (the college ERP that admission data comes from) ──
  AMS_NAME: 'AMS',                    // what the ERP is called on the dashboard
  ASSIGN_SHEET: 'Dashboard Assignments',   // moves made in the dashboard, kept apart from the AMS data
  IMPORT_LOG_SHEET: 'AMS Import Log',
  BACKUP_SHEET: 'AMS Previous Import',     // hidden copy of the data before the last full import

  // ── Enquiries sheet ──
  ENQUIRY_SHEET_ID: '',               // set by the menu "Set up Enquiries sheet…"
  ENQUIRY_STATUSES: ['New', 'Contacted', 'Follow-up', 'Visited campus', 'Applied', 'Admitted', 'Not interested'],
  CLOSED_ENQUIRY_STATUSES: ['admitted', 'not interested', 'joined elsewhere', 'closed'],
  ENQUIRY_SOURCES: ['Phone call', 'Walk-in', 'WhatsApp', 'Website', 'Referral', 'Social media', 'Education fair', 'Other'],

  // ── Payments sheet (view access is enough) ──
  PAYMENT_SHEET_ID: '',               // set by the menu "Connect Payments sheet…"
  PAYMENT_TAB: '',                    // set by the menu; the tab that lists the payments
  PAYMENT_COLUMNS: {                  // exact headings, only if auto-detection picks the wrong column
    date: '', receipt: '', appNo: '', name: '', mobile: '', course: '', branch: '',
    description: '', amount: '', advance: '', totalFee: '', balance: '', mode: ''
  },

  // ── Emails & refresh ──
  REPORT_EMAILS: [],                  // empty = the account that turns emails on
  REPORT_HOUR: 19,                    // hour (0–23) for the automatic emails
  AUTO_REFRESH_SECONDS: 60            // how often an open dashboard re-checks the sheets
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

const ENQ_TAB = 'Enquiries';
const ENQ_HEADERS = ['Enquiry ID', 'Date', 'Student Name', 'Mobile', 'Parent / Alternate Number', 'Email', 'Course Interested',
  'Department Interested', 'City / District', 'School / Board', '12th Marks / Cut-off', 'Source', 'Status', 'Next Follow-up',
  'Handled By', 'Remarks', 'Last Updated'];
const ENQ_FIELDS = {
  id: { label: 'Enquiry ID', aliases: ['enquiry id', 'inquiry id', 'enquiry no', 'enquiry number', 'id'], exclude: ['mail'] },
  followUp: { label: 'Next Follow-up', aliases: ['next follow up', 'next followup', 'follow up date', 'followup date', 'next call', 'follow up'], exclude: [] },
  updated: { label: 'Last Updated', aliases: ['last updated', 'updated on', 'updated at'], exclude: [] },
  date: { label: 'Date', aliases: ['date', 'timestamp', 'enquiry date', 'date of enquiry', 'call date', 'enquired on'], exclude: ['birth', 'dob', 'follow', 'update'] },
  altPhone: { label: 'Parent / Alternate Number', aliases: ['parent alternate number', 'parent number', 'parent mobile', 'parents number', 'alternate number', 'alternate mobile', 'alternative number', 'father mobile', 'mother mobile', 'guardian number', 'other number', 'landline'], exclude: [] },
  mobile: { label: 'Mobile', aliases: ['mobile', 'mobile number', 'mobile no', 'student mobile', 'phone', 'phone number', 'contact number', 'contact no', 'whatsapp', 'number'], exclude: ['parent', 'father', 'mother', 'alternate', 'alternative', 'guardian', 'other', 'enquiry'] },
  email: { label: 'Email', aliases: ['email', 'email id', 'email address', 'mail id', 'e mail'], exclude: ['parent', 'father'] },
  handledBy: { label: 'Handled By', aliases: ['handled by', 'attended by', 'taken by', 'staff', 'counsellor', 'counselor', 'caller'], exclude: [] },
  name: { label: 'Student Name', aliases: ['student name', 'name of the student', 'candidate name', 'name'], exclude: ['father', 'mother', 'parent', 'school', 'college', 'staff', 'handled', 'course', 'department'] },
  course: { label: 'Course Interested', aliases: ['course interested', 'interested course', 'course', 'programme', 'program'], exclude: ['previous', 'studied'] },
  department: { label: 'Department Interested', aliases: ['department interested', 'interested department', 'department', 'branch', 'dept', 'specialization', 'specialisation'], exclude: [] },
  city: { label: 'City / District', aliases: ['city district', 'city', 'district', 'place', 'location', 'town', 'native place', 'address'], exclude: ['mail'] },
  school: { label: 'School / Board', aliases: ['school board', 'school', 'school name', 'board', 'college name', 'institution'], exclude: [] },
  marks: { label: '12th Marks / Cut-off', aliases: ['12th marks cut off', '12th marks', 'marks', 'cut off', 'cutoff', 'percentage', 'score'], exclude: [] },
  source: { label: 'Source', aliases: ['source', 'enquiry source', 'how did you hear', 'mode of enquiry', 'enquiry mode', 'enquiry type'], exclude: [] },
  status: { label: 'Status', aliases: ['status', 'enquiry status', 'lead status'], exclude: [] },
  remarks: { label: 'Remarks', aliases: ['remarks', 'notes', 'comments', 'details', 'basic details'], exclude: [] }
};
const ENQ_ORDER = ['id', 'followUp', 'updated', 'date', 'altPhone', 'mobile', 'email', 'handledBy', 'name', 'course', 'department', 'city', 'school', 'marks', 'source', 'status', 'remarks'];

const PAY_FIELDS = {
  date: { label: 'Date', aliases: ['payment date', 'paid on', 'date of payment', 'receipt date', 'transaction date', 'date', 'timestamp'], exclude: ['birth', 'dob', 'due'] },
  receipt: { label: 'Receipt No', aliases: ['receipt no', 'receipt number', 'receipt', 'bill no', 'bill number', 'voucher no', 'transaction id', 'transaction no', 'reference no', 'ref no', 'utr', 'challan no'], exclude: [] },
  appNo: { label: 'Application No', aliases: FIELDS.appNo.aliases, exclude: ['mobile', 'phone', 'receipt', 'bill', 'transaction'] },
  advance: { label: 'Advance', aliases: ['advance amount', 'advance paid', 'advance fee', 'advance'], exclude: [] },
  balance: { label: 'Balance', aliases: ['balance amount', 'balance', 'balance due', 'due amount', 'amount due', 'pending amount', 'outstanding'], exclude: [] },
  totalFee: { label: 'Total Fee', aliases: ['total fee', 'total fees', 'fee amount', 'total amount', 'annual fee', 'course fee', 'fees fixed'], exclude: ['paid', 'received', 'collected'] },
  amount: { label: 'Amount Paid', aliases: ['amount paid', 'paid amount', 'amount received', 'received amount', 'amount collected', 'fees paid', 'fee paid', 'amount', 'paid'], exclude: ['due', 'balance', 'pending'] },
  description: { label: 'Description', aliases: ['description', 'particulars', 'purpose', 'fee type', 'fee head', 'fee description', 'payment for', 'paid for', 'towards', 'narration', 'details'], exclude: [] },
  mode: { label: 'Mode', aliases: ['mode of payment', 'payment mode', 'mode', 'payment method', 'payment type'], exclude: [] },
  name: { label: 'Student Name', aliases: FIELDS.name.aliases, exclude: FIELDS.name.exclude },
  mobile: { label: 'Mobile', aliases: FIELDS.mobile.aliases, exclude: FIELDS.mobile.exclude },
  course: { label: 'Course', aliases: FIELDS.course.aliases, exclude: FIELDS.course.exclude },
  branch: { label: 'Branch', aliases: FIELDS.branch.aliases, exclude: FIELDS.branch.exclude }
};
const PAY_ORDER = ['date', 'receipt', 'appNo', 'advance', 'balance', 'totalFee', 'amount', 'description', 'mode', 'name', 'mobile', 'course', 'branch'];

const LOG_HEADERS = ['Timestamp', 'Changed By', 'Sheet Row', 'Student', 'Application No',
  'From Course', 'From Branch', 'From Quota', 'To Course', 'To Branch', 'To Quota', 'Reason', 'Sheet Tab'];
const ASSIGN_HEADERS = ['Student Key', 'Application No', 'Student Name', 'Assigned Course', 'Assigned Branch', 'Assigned Quota',
  'AMS Course (when assigned)', 'AMS Branch (when assigned)', 'AMS Quota (when assigned)', 'Reason', 'Assigned By', 'Assigned On'];
const IMPORT_HEADERS = ['Imported On', 'Imported By', 'File', 'Mode', 'Tab', 'Rows in File', 'New', 'Changed', 'No Longer in AMS', 'Rows Now'];
// Tabs the dashboard creates for itself — never read as admissions.
function ownTabs_() { return [CONFIG.LOG_SHEET, CONFIG.SEAT_MATRIX_SHEET, CONFIG.ASSIGN_SHEET, CONFIG.IMPORT_LOG_SHEET, CONFIG.BACKUP_SHEET]; }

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
    .addItem('Open dashboard (web page)', 'openWebPage')
    .addItem('Open dashboard inside this sheet', 'openDashboard')
    .addItem('Check column mapping', 'showColumnMapping')
    .addSeparator()
    .addItem('Set up Enquiries sheet…', 'setupEnquirySheet')
    .addItem('Connect Payments sheet…', 'connectPaymentSheet')
    .addItem('Choose admission tabs…', 'chooseAdmissionTabs')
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
  const html = HtmlService.createHtmlOutputFromFile('Index')
    .append('<script>window.DASH_MODE = "sheet";</script>')          // lets the page offer the full web page
    .setWidth(1360).setHeight(860);
  SpreadsheetApp.getUi().showModalDialog(html, CONFIG.APP_TITLE);
}

/** The dashboard's own web page link (empty until it is deployed as a web app). */
function webAppUrl_() {
  if (CONFIG.WEB_APP_URL) return CONFIG.WEB_APP_URL;
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

/** Menu: shows the web page link, or how to publish it the first time. */
function openWebPage() {
  const url = webAppUrl_();
  const box = 'font:14px Arial,sans-serif;line-height:1.5;color:#191919';
  const html = url
    ? '<div style="' + box + '"><p>The dashboard is a web page of its own — full screen, on a laptop or a phone. Only your Google account can open it.</p>' +
      '<p><a href="' + escHtml_(url) + '" target="_blank" rel="noopener" style="display:inline-block;background:#191919;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open the dashboard ↗</a></p>' +
      '<p style="color:#555">Bookmark it. The link:</p><input value="' + escHtml_(url) + '" readonly onclick="this.select()" style="width:100%;padding:7px;border:1px solid #ccc;border-radius:6px"></div>'
    : '<div style="' + box + '"><p><b>The web page isn\'t published yet.</b> Do this once (about 2 minutes):</p><ol style="padding-left:20px">' +
      '<li>Menu <b>Extensions → Apps Script</b></li>' +
      '<li>Top right: <b>Deploy → New deployment</b></li>' +
      '<li>Click the ⚙ next to “Select type” and choose <b>Web app</b></li>' +
      '<li>Execute as: <b>Me</b> &nbsp;·&nbsp; Who has access: <b>Only myself</b></li>' +
      '<li><b>Deploy</b>, allow access, and copy the <b>Web app URL</b></li></ol>' +
      '<p>Then choose <b>Admissions Dashboard → Open dashboard (web page)</b> again and the link appears here. ' +
      'If it still doesn\'t, paste the URL into <b>WEB_APP_URL</b> at the top of Code.gs.</p></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(480).setHeight(url ? 270 : 380), 'Dashboard web page');
}

// ─────────────────────────── 4. DATA FOR THE PAGE ──────────────────────────

/**
 * Returns everything the dashboard needs as a JSON string. If the page already
 * has the current data (same digest) only a tiny "unchanged" reply is sent.
 */
function getDashboardData(clientDigest) {
  const ctxs = getContexts_();
  const ss = ctxs[0].ss;
  const tz = tz_(ss);
  // Assignments the AMS has caught up with are no longer needed.
  let assigns = readAssignments_(ss, tz);
  if (assigns.length) {
    const lock = LockService.getScriptLock();
    if (lock.tryLock(0)) {
      try { if (retireSynced_(ss, ctxs, assigns)) assigns = readAssignments_(ss, tz); }
      catch (e) { /* view-only users cannot tidy up; harmless */ }
      finally { lock.releaseLock(); }
    }
  }
  const rows = [];
  ctxs.forEach(function (c, s) { collect_(c, tz).forEach(function (row) { row.s = s; rows.push(row); }); });
  const core = {
    tabs: ctxs.map(function (c) { return { name: c.sheet.getName(), gid: c.sheet.getSheetId(), headerRow: c.headerIdx + 1, headers: c.headers, map: c.map }; }),
    rows: rows,
    seats: readSeatMatrix_(ss),
    log: readLog_(ss, tz, 500),
    assignments: assigns.map(function (a) { return { key: a.key, appNo: a.appNo, name: a.name, to: a.to, was: a.was, reason: a.reason, by: a.by, when: a.when, t: a.t }; }),
    imports: readImportLog_(ss, tz, 10),
    enquiries: readEnquiries_(tz),
    payments: readPayments_(tz),
    today: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
  };
  const body = JSON.stringify(core);
  const digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body, Utilities.Charset.UTF_8));
  if (clientDigest && clientDigest === digest) {
    return JSON.stringify({ unchanged: true, digest: digest });
  }
  const labels = function (defs) { return Object.keys(defs).reduce(function (o, k) { o[k] = defs[k].label; return o; }, {}); };
  const meta = {
    title: CONFIG.APP_TITLE,
    institution: CONFIG.INSTITUTION_NAME,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    timezone: tz,
    quotaOptions: CONFIG.QUOTA_OPTIONS,
    inactiveStatuses: CONFIG.INACTIVE_STATUSES,
    autoRefreshSeconds: CONFIG.AUTO_REFRESH_SECONDS,
    seatSheet: CONFIG.SEAT_MATRIX_SHEET,
    logSheet: CONFIG.LOG_SHEET,
    amsName: CONFIG.AMS_NAME,
    assignSheet: CONFIG.ASSIGN_SHEET,
    webAppUrl: webAppUrl_(),
    canEdit: isEditor_(),
    fieldLabels: labels(FIELDS),
    enquiryLabels: labels(ENQ_FIELDS),
    paymentLabels: labels(PAY_FIELDS),
    enquiryStatuses: CONFIG.ENQUIRY_STATUSES,
    closedEnquiryStatuses: CONFIG.CLOSED_ENQUIRY_STATUSES,
    enquirySources: CONFIG.ENQUIRY_SOURCES,
    user: currentUser_()
  };
  return '{"digest":' + JSON.stringify(digest) + ',"meta":' + JSON.stringify(meta) + ',"core":' + body + '}';
}

// ─────────────────────── 5. MOVES / ASSIGNMENTS & AMS IMPORT ────────────────

/**
 * Moves / assigns students to a new quota / course / branch.
 * The AMS data is never edited: the decision is stored in the Dashboard
 * Assignments tab (one row per student, matched by Application No) and shown
 * on top of the AMS data until the AMS shows the same value.
 * request = { students: [{ key, name, ams: {course, branch, quota} }], to: { quota?, course?, branch? }, reason }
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
    const ctxs = getContexts_();
    const ss = ctxs[0].ss;
    const tz = tz_(ss);
    const index = amsIndex_(ctxs);
    const byKey = {};
    readAssignments_(ss, tz).forEach(function (a) { byKey[a.key] = a; });
    const sh = getAssignSheet_(ss);
    const reason = clean_(req.reason).slice(0, 500);
    const who = currentUser_();
    const now = new Date();
    const moved = [], failed = [], logRows = [], updates = [], appends = [], removeRows = [];
    const seen = {};

    list.forEach(function (s) {
      const key = String(s.key || '');
      const name = clean_(s.name);
      if (!key || seen[key]) { if (!key) failed.push({ key: key, name: name, error: 'This student has no Application No, mobile or name to match on.' }); return; }
      seen[key] = true;
      const hit = index[key] && index[key][0];
      if (!hit) { failed.push({ key: key, name: name, error: 'This student is no longer in the ' + CONFIG.AMS_NAME + ' data. Refresh and try again.' }); return; }
      const ams = hit.cur, exp = s.ams || {};
      const stale = ['course', 'branch', 'quota'].some(function (f) {
        return hit.ctx.map[f] !== undefined && exp[f] !== undefined && !same_(exp[f], ams[f]);
      });
      if (stale) { failed.push({ key: key, name: name || ams.name, error: 'The ' + CONFIG.AMS_NAME + ' data for this student changed after the dashboard loaded. Refresh and try again.' }); return; }
      const missing = Object.keys(target).filter(function (f) { return hit.ctx.map[f] === undefined; })[0];
      if (missing) { failed.push({ key: key, name: ams.name, error: 'No "' + FIELDS[missing].label + '" column in the ' + CONFIG.AMS_NAME + ' data.' }); return; }
      const prev = byKey[key];
      const before = {}, after = {};
      ['course', 'branch', 'quota'].forEach(function (f) {
        before[f] = (prev && prev.to[f]) || ams[f];
        after[f] = target[f] || before[f];
      });
      if (['course', 'branch', 'quota'].every(function (f) { return same_(after[f], before[f]); })) {
        failed.push({ key: key, name: ams.name, error: 'Already in the chosen quota / course / branch.' });
        return;
      }
      // Only what differs from the AMS needs to be remembered.
      const assign = {};
      ['course', 'branch', 'quota'].forEach(function (f) { if (!same_(after[f], ams[f])) assign[f] = after[f]; });
      if (!Object.keys(assign).length) {
        if (prev) removeRows.push(prev.row);                    // back to what the AMS says
      } else {
        const row = [key, ams.appNo, ams.name, assign.course || '', assign.branch || '', assign.quota || '',
          ams.course, ams.branch, ams.quota, reason, who, now];
        if (prev) updates.push({ row: prev.row, values: row }); else appends.push(row);
      }
      logRows.push([now, who, hit.r, ams.name, ams.appNo, before.course, before.branch, before.quota, after.course, after.branch, after.quota, reason, hit.ctx.sheet.getName()]);
      moved.push({ key: key, name: ams.name, pending: Object.keys(assign).length > 0 });
    });

    updates.forEach(function (u) { sh.getRange(u.row, 1, 1, ASSIGN_HEADERS.length).setValues([u.values]); });
    if (appends.length) sh.getRange(sh.getLastRow() + 1, 1, appends.length, ASSIGN_HEADERS.length).setValues(appends);
    removeRows.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
    if (logRows.length) appendLog_(ss, logRows);
    SpreadsheetApp.flush();
    return JSON.stringify({ moved: moved, failed: failed });
  } finally {
    lock.releaseLock();
  }
}

/** Drops dashboard assignments so the AMS values apply again. request = { keys: [...], reason } */
function clearAssignments(requestJson) {
  const req = JSON.parse(requestJson || '{}');
  if (!isEditor_()) throw new Error('You do not have permission to change assignments.');
  const keys = (req.keys || []).map(String);
  if (!keys.length) throw new Error('Nothing selected.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another change is being saved right now. Please try again in a moment.');
  try {
    const ctxs = getContexts_();
    const ss = ctxs[0].ss;
    const tz = tz_(ss);
    const index = amsIndex_(ctxs);
    const sh = getAssignSheet_(ss);
    const who = currentUser_(), now = new Date(), reason = clean_(req.reason) || 'Back to ' + CONFIG.AMS_NAME + ' value';
    const rows = [], logRows = [];
    readAssignments_(ss, tz).forEach(function (a) {
      if (keys.indexOf(a.key) < 0) return;
      rows.push(a.row);
      const hit = index[a.key] && index[a.key][0];
      const ams = hit ? hit.cur : { course: a.was.course, branch: a.was.branch, quota: a.was.quota };
      logRows.push([now, who, hit ? hit.r : '', a.name, a.appNo,
        a.to.course || ams.course, a.to.branch || ams.branch, a.to.quota || ams.quota, ams.course, ams.branch, ams.quota, reason, hit ? hit.ctx.sheet.getName() : '']);
    });
    rows.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
    if (logRows.length) appendLog_(ss, logRows);
    SpreadsheetApp.flush();
    return JSON.stringify({ cleared: rows.length });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Imports an export from the AMS (read in the browser from Excel / CSV).
 * request = { fileName, mode: 'replace' | 'upsert', tab, headers: [...], rows: [[...]] }
 *  replace — the file is the full student list: the tab is backed up, then replaced.
 *  upsert  — the file has only new / changed students: rows are matched by
 *            Application No (or mobile + name), updated or added; others stay.
 * Dashboard assignments are kept either way.
 */
function importAmsData(requestJson) {
  const req = JSON.parse(requestJson || '{}');
  if (!isEditor_()) throw new Error('You do not have permission to import ' + CONFIG.AMS_NAME + ' data.');
  const headers = (req.headers || []).map(function (h) { return clean_(h); });
  if (!headers.some(Boolean)) throw new Error('The file has no heading row.');
  const width = headers.length;
  const rows = (Array.isArray(req.rows) ? req.rows : []).map(function (r) {
    const x = [];
    for (let i = 0; i < width; i++) x.push(r && r[i] != null ? String(r[i]).trim() : '');
    return x;
  }).filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  if (!rows.length) throw new Error('The file has no student rows.');
  const fmap = detectColumns_(headers, rows);
  if (fmap.name === undefined && fmap.appNo === undefined) throw new Error('No Student Name or Application No column was found in the file. Check that the first rows of the export hold the column headings.');
  const fileKey = function (r) { return studentKey_(pickAt_(r, fmap.appNo), pickAt_(r, fmap.mobile), pickAt_(r, fmap.name)); };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) throw new Error('Another change is being saved right now. Please try again in a moment.');
  try {
    const ctxs = getContexts_();
    const ss = ctxs[0].ss;
    const ctx = (req.tab && ctxs.filter(function (c) { return c.sheet.getName() === req.tab; })[0]) || ctxs[0];
    const sheet = ctx.sheet;
    const oldRows = ctx.display.slice(ctx.headerIdx + 1).filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    const oldKey = function (r) { return studentKey_(pick_(ctx, r, 'appNo'), pick_(ctx, r, 'mobile'), pick_(ctx, r, 'name')); };
    let added = 0, changed = 0, removed = 0, total = 0;
    const mode = req.mode === 'upsert' ? 'upsert' : 'replace';

    if (mode === 'upsert') {
      let tabHeaders = ctx.headers.some(Boolean) ? ctx.headers.slice() : headers.slice();
      const colFor = headers.map(function (h) {
        let i = tabHeaders.map(normHeader_).indexOf(normHeader_(h));
        if (i < 0 && h) { tabHeaders.push(h); i = tabHeaders.length - 1; }
        return i;
      });
      const data = oldRows.map(function (r) { const x = r.slice(); while (x.length < tabHeaders.length) x.push(''); return x; });
      const tmap = detectColumns_(tabHeaders, data);
      const idx = {};
      data.forEach(function (r, i) {
        const k = studentKey_(pickAt_(r, tmap.appNo), pickAt_(r, tmap.mobile), pickAt_(r, tmap.name));
        if (k && idx[k] === undefined) idx[k] = i;
      });
      rows.forEach(function (fr) {
        const k = fileKey(fr);
        if (k && idx[k] !== undefined) {
          const t = data[idx[k]];
          let diff = false;
          // A blank cell in a partial export means "not given", so it never erases what is there.
          colFor.forEach(function (ci, j) { if (ci >= 0 && fr[j] !== '' && String(t[ci]) !== fr[j]) { t[ci] = fr[j]; diff = true; } });
          if (diff) changed++;
        } else {
          const t = tabHeaders.map(function () { return ''; });
          colFor.forEach(function (ci, j) { if (ci >= 0) t[ci] = fr[j]; });
          data.push(t);
          if (k) idx[k] = data.length - 1;
          added++;
        }
      });
      writeTable_(sheet, ctx.headerIdx, tabHeaders, data);
      total = data.length;
    } else {
      const fileByKey = {};
      rows.forEach(function (r) { const k = fileKey(r); if (k) fileByKey[k] = r; });
      const oldByKey = {};
      oldRows.forEach(function (r) { const k = oldKey(r); if (k) oldByKey[k] = r; });
      Object.keys(fileByKey).forEach(function (k) {
        const o = oldByKey[k];
        if (!o) { added++; return; }
        const n = fileByKey[k];
        if (['name', 'course', 'branch', 'quota'].some(function (f) { return !same_(pick_(ctx, o, f), pickAt_(n, fmap[f])); })) changed++;
      });
      removed = Object.keys(oldByKey).filter(function (k) { return !fileByKey[k]; }).length;
      if (oldRows.length) backupTab_(ss, sheet);
      sheet.clearContents();
      writeTable_(sheet, 0, headers, rows);
      total = rows.length;
    }

    appendImportLog_(ss, [new Date(), currentUser_(), clean_(req.fileName).slice(0, 200) || '(file)', mode === 'upsert' ? 'Add & update' : 'Full replace',
      sheet.getName(), rows.length, added, changed, removed, total]);
    SpreadsheetApp.flush();
    let retired = 0;
    try { retired = retireSynced_(ss, getContexts_(), readAssignments_(ss, tz_(ss))); } catch (e) { retired = 0; }
    return JSON.stringify({ added: added, changed: changed, removed: removed, total: total, tab: sheet.getName(), mode: mode, confirmed: retired });
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────────── 6. ENQUIRIES ────────────────────────────────

/** Adds a new enquiry row. enquiry = { name, mobile, altPhone, email, course, department, city, school, marks, source, status, followUp, handledBy, remarks } */
function addEnquiry(enquiryJson) {
  const e = JSON.parse(enquiryJson || '{}');
  const name = clean_(e.name), mobile = clean_(e.mobile), email = clean_(e.email);
  if (!name) throw new Error('Enter the student\'s name.');
  if (!mobile && !email) throw new Error('Enter a mobile number or an email ID.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another change is being saved right now. Please try again in a moment.');
  try {
    const ctx = enquiryContext_();
    const tz = tz_(ctx.ss);
    const now = new Date();
    const id = nextEnquiryId_(ctx);
    const row = ctx.headers.map(function () { return ''; });
    const set = function (k, val) { if (ctx.map[k] !== undefined && val !== undefined && val !== null && val !== '') row[ctx.map[k]] = val; };
    set('id', id);
    set('date', now);
    set('name', name);
    set('mobile', mobile);
    ['altPhone', 'email', 'course', 'department', 'city', 'school', 'marks', 'source'].forEach(function (k) { set(k, clean_(e[k])); });
    set('status', clean_(e.status) || CONFIG.ENQUIRY_STATUSES[0]);
    set('followUp', keyToDate_(e.followUp));
    set('handledBy', clean_(e.handledBy) || currentUser_());
    const note = clean_(e.remarks);
    set('remarks', note ? Utilities.formatDate(now, tz, 'dd MMM') + ': ' + note : '');
    set('updated', now);
    const r = ctx.display.length + 1;
    ctx.sheet.getRange(r, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    return JSON.stringify({ id: id, r: r });
  } finally {
    lock.releaseLock();
  }
}

/** Updates status / follow-up / remarks of one enquiry. request = { id, r, expect: {name, mobile}, changes: {...} } */
function updateEnquiry(requestJson) {
  const req = JSON.parse(requestJson || '{}');
  const ch = req.changes || {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another change is being saved right now. Please try again in a moment.');
  try {
    const ctx = enquiryContext_();
    const tz = tz_(ctx.ss);
    let r = 0;
    if (req.id && ctx.map.id !== undefined) {
      for (let i = ctx.headerIdx + 1; i < ctx.display.length; i++) {
        if (same_(ctx.display[i][ctx.map.id], req.id)) { r = i + 1; break; }
      }
    }
    if (!r) {
      const rr = Number(req.r), exp = req.expect || {};
      if (rr > ctx.headerIdx + 1 && rr <= ctx.display.length) {
        const v = ctx.display[rr - 1];
        const ok = ['name', 'mobile'].every(function (f) { return ctx.map[f] === undefined || exp[f] === undefined || same_(exp[f], v[ctx.map[f]]); });
        if (ok) r = rr;
      }
    }
    if (!r) throw new Error('This enquiry was not found — it may have been changed or deleted in the sheet. Refresh and try again.');
    const now = new Date();
    const write = function (k, val) { if (ctx.map[k] !== undefined) ctx.sheet.getRange(r, ctx.map[k] + 1).setValue(val); };
    ['status', 'handledBy', 'course', 'department', 'source'].forEach(function (k) { if (ch[k] !== undefined) write(k, clean_(ch[k])); });
    if (ch.followUp !== undefined) write('followUp', ch.followUp ? keyToDate_(ch.followUp) : '');
    if (clean_(ch.remarks) && ctx.map.remarks !== undefined) {
      const old = String(ctx.display[r - 1][ctx.map.remarks] || '').trim();
      const line = Utilities.formatDate(now, tz, 'dd MMM') + ': ' + clean_(ch.remarks).slice(0, 500);
      write('remarks', old ? old + '\n' + line : line);
    }
    write('updated', now);
    SpreadsheetApp.flush();
    return JSON.stringify({ ok: true, r: r });
  } finally {
    lock.releaseLock();
  }
}

/** Menu: creates (or connects) the Enquiries sheet and formats it with dropdowns. */
function setupEnquirySheet() {
  const ui = SpreadsheetApp.getUi();
  const cur = setting_('ENQUIRY_SHEET_ID');
  const res = ui.prompt('Set up the Enquiries sheet',
    (cur ? 'Currently connected: https://docs.google.com/spreadsheets/d/' + cur + '\n\n' : '') +
    'Paste the link of the Google Sheet to use for phone enquiries.\n\n' +
    '• To keep it in the same Drive folder as this sheet: open that folder in Google Drive, click New → Google Sheets, then copy the new sheet\'s link and paste it here.\n' +
    '• Leave this box empty to create a new sheet called "Admission Enquiries" in your My Drive.\n\n' +
    'Existing rows in a sheet you paste are kept; missing columns are added at the end.',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const text = res.getResponseText().trim();
  let ss;
  if (text) {
    const id = idFromUrl_(text);
    if (!id) { alert_('That does not look like a Google Sheets link. Nothing was changed.'); return; }
    try { ss = SpreadsheetApp.openById(id); } catch (e) { alert_(friendlyOpenError_(e, 'Enquiries')); return; }
  } else {
    ss = SpreadsheetApp.create('Admission Enquiries');
  }
  const sh = prepareEnquiryTab_(ss);
  props_().setProperty('ENQUIRY_SHEET_ID', ss.getId());
  alert_('The Enquiries sheet is ready (tab "' + sh.getName() + '"):\n' + ss.getUrl() +
    '\n\n• Share it as Editor with the staff who take phone enquiries — they can type in it directly, with dropdowns for department, source and status.' +
    '\n• Enquiries can also be added and followed up from the dashboard\'s Enquiries tab.' +
    (text ? '' : '\n• It was created in your My Drive. To keep it next to the master sheet, move it in Google Drive (right-click → Organise → Move).'));
}

// ───────────────────────────── 7. PAYMENTS ─────────────────────────────────

/** Menu: connects the accounts office's payment sheet (view access is enough). */
function connectPaymentSheet() {
  const ui = SpreadsheetApp.getUi();
  const cur = setting_('PAYMENT_SHEET_ID');
  const res = ui.prompt('Connect the Payments sheet',
    (cur ? 'Currently connected: https://docs.google.com/spreadsheets/d/' + cur + '\n\n' : '') +
    'Paste the link of the Google Sheet that lists advance / fee payments.\n' +
    'View-only access is enough — the dashboard never changes that sheet.\n\n' +
    'Type REMOVE to disconnect it.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const text = res.getResponseText().trim();
  if (/^remove$/i.test(text)) { props_().deleteProperty('PAYMENT_SHEET_ID'); props_().deleteProperty('PAYMENT_TAB'); alert_('The Payments sheet is disconnected.'); return; }
  const id = idFromUrl_(text);
  if (!id) { alert_('That does not look like a Google Sheets link. Nothing was changed.'); return; }
  let ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) { alert_(friendlyOpenError_(e, 'Payments')); return; }
  let sh = bestTab_(ss, payDetect_, []);
  const tabs = ss.getSheets().map(function (s) { return s.getName(); });
  if (tabs.length > 1) {
    const r2 = ui.prompt('Which tab has the payments?', 'Tabs in that sheet: ' + tabs.join(', ') + '\n\nPress OK to use "' + sh.getName() + '", or type another tab name.', ui.ButtonSet.OK_CANCEL);
    if (r2.getSelectedButton() !== ui.Button.OK) return;
    const want = r2.getResponseText().trim();
    if (want) {
      const found = ss.getSheetByName(want);
      if (!found) { alert_('No tab called "' + want + '". Nothing was changed.'); return; }
      sh = found;
    }
  }
  props_().setProperty('PAYMENT_SHEET_ID', id);
  props_().setProperty('PAYMENT_TAB', sh.getName());
  const pay = readPayments_(tz_(ss));
  const lines = PAY_ORDER.map(function (f) {
    const i = pay.map ? pay.map[f] : undefined;
    return '• ' + PAY_FIELDS[f].label + ': ' + (i === undefined ? '—' : '"' + pay.headers[i] + '"');
  });
  alert_('Connected "' + ss.getName() + '" › "' + sh.getName() + '" (' + (pay.rows ? pay.rows.length : 0) + ' rows).\n\nColumns found:\n' + lines.join('\n') +
    '\n\nPayments are matched to admitted students by Application No, then Mobile, then Name. If a column is wrong, type its heading in PAYMENT_COLUMNS in Code.gs.');
}

// ───────────────────────────── 8. REPORTS ──────────────────────────────────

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

// ───────────────────────────── 9. SETUP HELPERS ────────────────────────────

/** Menu: shows which column was matched to which field, for all three sheets. */
function showColumnMapping() {
  const ctxs = getContexts_();
  const parts = ctxs.map(function (ctx) {
    return 'ADMISSIONS — tab "' + ctx.sheet.getName() + '", header row ' + (ctx.headerIdx + 1) + '\n' + FIELD_ORDER.map(function (f) {
      const i = ctx.map[f];
      return '• ' + FIELDS[f].label + ': ' + (i === undefined ? '— not found —' : '"' + ctx.headers[i] + '" (column ' + colLetter_(i + 1) + ')');
    }).join('\n');
  });
  const tz = tz_(ctxs[0].ss);
  const enq = readEnquiries_(tz);
  parts.push('ENQUIRIES — ' + (!enq.configured ? 'not set up yet (menu: Set up Enquiries sheet…)' : enq.error ? enq.error : '"' + enq.name + '" › "' + enq.sheetName + '", ' + enq.rows.length + ' enquiries'));
  const pay = readPayments_(tz);
  parts.push('PAYMENTS — ' + (!pay.configured ? 'not connected (menu: Connect Payments sheet…)' : pay.error ? pay.error : '"' + pay.name + '" › "' + pay.sheetName + '", ' + pay.rows.length + ' rows; ' +
    PAY_ORDER.filter(function (f) { return pay.map[f] !== undefined; }).map(function (f) { return PAY_FIELDS[f].label + ' = "' + pay.headers[pay.map[f]] + '"'; }).join(', ')));
  alert_(parts.join('\n\n') + '\n\nIf something is wrong, type the exact heading in CONFIG.COLUMNS (admissions) or CONFIG.PAYMENT_COLUMNS (payments) at the top of Code.gs.');
}

/** Menu: lets the Dean read admissions from more than one tab (e.g. old master + Form Responses). */
function chooseAdmissionTabs() {
  const ui = SpreadsheetApp.getUi();
  const ss = getSpreadsheet_();
  const all = ss.getSheets().map(function (s) { return s.getName(); })
    .filter(function (n) { return ownTabs_().indexOf(n) < 0; });
  const current = getContexts_().map(function (c) { return c.sheet.getName(); });
  const res = ui.prompt('Which tabs hold admissions?',
    'Tabs in this sheet: ' + all.join(', ') + '\nNow using: ' + current.join(', ') +
    '\n\nType the tab names separated by commas (for example: Master, Form Responses 1).\nLeave empty to let the dashboard choose automatically.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const names = res.getResponseText().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  const missing = names.filter(function (n) { return !ss.getSheetByName(n); });
  if (missing.length) { alert_('Not found: ' + missing.join(', ') + '. Nothing was changed.'); return; }
  if (names.length) props_().setProperty('ADMISSION_TABS', names.join(','));
  else props_().deleteProperty('ADMISSION_TABS');
  alert_('The dashboard now reads admissions from: ' + getContexts_().map(function (c) { return c.sheet.getName(); }).join(', '));
}

/** Menu: creates a Seat Matrix tab pre-filled with every course / branch / quota. */
function createSeatMatrix() {
  const ctxs = getContexts_();
  const ss = ctxs[0].ss;
  if (ss.getSheetByName(CONFIG.SEAT_MATRIX_SHEET)) {
    alert_('A "' + CONFIG.SEAT_MATRIX_SHEET + '" tab already exists. Fill in the Intake column there.');
    return;
  }
  const tz = tz_(ss);
  const combos = {}, quotas = {};
  ctxs.forEach(function (ctx) {
    collect_(ctx, tz).forEach(function (x) {
      const c = pick_(ctx, x.v, 'course'), b = pick_(ctx, x.v, 'branch'), q = pick_(ctx, x.v, 'quota');
      const k = normVal_(c) + '|' + normVal_(b);
      if (!combos[k] && (c || b)) combos[k] = [c, b];
      if (q && !quotas[normVal_(q)]) quotas[normVal_(q)] = q;
    });
  });
  let qList = Object.keys(quotas).map(function (k) { return quotas[k]; }).sort();
  if (!qList.length) qList = CONFIG.QUOTA_OPTIONS.slice();
  const rows = [];
  Object.keys(combos).sort().forEach(function (k) {
    qList.forEach(function (q) { rows.push([combos[k][0], combos[k][1], q, '']); });
  });
  const sh = ss.insertSheet(CONFIG.SEAT_MATRIX_SHEET, ss.getSheets().length);
  sh.getRange(1, 1, 1, 4).setValues([['Course', 'Branch', 'Quota', 'Intake']]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, 4);
  alert_('Created the "' + CONFIG.SEAT_MATRIX_SHEET + '" tab with ' + rows.length + ' rows.\n\nType the number of sanctioned seats in the Intake column. ' +
    'To give one total for a branch instead of per quota, leave Quota empty on that row. The dashboard will then show seats filled and vacancies.');
}

// ───────────────────────────── 10. INTERNALS ───────────────────────────────

function props_() { return PropertiesService.getScriptProperties(); }

/** A setting from CONFIG, or (when CONFIG leaves it empty) from what the menu saved. */
function setting_(key) {
  const v = CONFIG[key];
  const isArr = Array.isArray(v);
  if (isArr ? v.length : (v !== undefined && v !== null && v !== '')) return v;
  const p = props_().getProperty(key);
  if (p === null || p === '') return isArr ? [] : '';
  return isArr ? p.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : p;
}

function idFromUrl_(text) {
  const m = String(text).match(/\/d\/([a-zA-Z0-9_-]{20,})/) || String(text).match(/^([a-zA-Z0-9_-]{20,})$/);
  return m ? m[1] : '';
}

function friendlyOpenError_(e, what) {
  const msg = String(e && e.message || e);
  if (/permission|not found|access/i.test(msg)) {
    return 'The ' + what + ' sheet could not be opened with this account (' + currentUser_() + '). Ask its owner to share it with you (Viewer is enough for Payments, Editor for Enquiries), or check the link.';
  }
  if (/excel|xlsx|office|not a google/i.test(msg)) {
    return 'The ' + what + ' file is an Excel file. Open it and choose File → Save as Google Sheets, then use the new link.';
  }
  return 'The ' + what + ' sheet could not be opened: ' + msg;
}

function getSpreadsheet_() {
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (ss) return ss;
  if (!CONFIG.SPREADSHEET_ID) throw new Error('Attach this script to the master Google Sheet (Extensions → Apps Script), or set SPREADSHEET_ID in Code.gs.');
  try {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  } catch (e) {
    throw new Error('Could not open the master sheet (' + e.message + '). If it is an Excel (.xlsx) file, open it and choose File → Save as Google Sheets, then add this script to the new copy.');
  }
}

/** The tab(s) that hold admissions. */
function getSourceSheets_(ss) {
  const names = setting_('ADMISSION_TABS');
  if (names.length) {
    return names.map(function (n) {
      const s = ss.getSheetByName(n);
      if (!s) throw new Error('No tab called "' + n + '" was found. Use the menu "Choose admission tabs…" to fix the list.');
      return s;
    });
  }
  if (CONFIG.SHEET_NAME) {
    const named = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (named) return [named];
    throw new Error('No tab called "' + CONFIG.SHEET_NAME + '" was found. Check SHEET_NAME in Code.gs.');
  }
  if (CONFIG.SHEET_GID !== '' && CONFIG.SHEET_GID !== null && CONFIG.SHEET_GID !== undefined) {
    const byGid = ss.getSheets().filter(function (s) { return String(s.getSheetId()) === String(CONFIG.SHEET_GID); })[0];
    if (byGid) return [byGid];
  }
  return [bestTab_(ss, detectByHeaders_, ownTabs_())];
}

/** The tab whose headings match a set of fields best. */
function bestTab_(ss, detector, skipNames) {
  const skip = (skipNames || []).map(function (n) { return String(n).toLowerCase(); });
  let best = null, bestScore = -1;
  ss.getSheets().forEach(function (s) {
    if (skip.indexOf(s.getName().toLowerCase()) >= 0) return;
    const rows = Math.min(s.getLastRow(), 15), cols = s.getLastColumn();
    if (rows < 1 || cols < 1) return;
    const vals = s.getRange(1, 1, rows, cols).getDisplayValues();
    const score = vals.reduce(function (m, r) { return Math.max(m, Object.keys(detector(r)).length); }, 0);
    if (score > bestScore) { best = s; bestScore = score; }
  });
  return best || ss.getSheets()[0];
}

function getContexts_() {
  const ss = getSpreadsheet_();
  return getSourceSheets_(ss).map(function (sheet) { return contextFor_(ss, sheet); });
}

function contextFor_(ss, sheet) {
  const lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) {
    return { ss: ss, sheet: sheet, headers: [], map: {}, headerIdx: 0, display: [] };
  }
  const display = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const headerIdx = CONFIG.HEADER_ROW > 0 ? Math.min(CONFIG.HEADER_ROW, display.length) - 1 : findHeaderRow_(display, detectByHeaders_);
  const headers = display[headerIdx].map(function (h) { return String(h).trim(); });
  const map = detectColumns_(headers, display.slice(headerIdx + 1));
  return { ss: ss, sheet: sheet, headers: headers, map: map, headerIdx: headerIdx, display: display };
}

/** Every non-blank admission row as { r: sheet row, t: millis, d: 'yyyy-MM-dd', v: [cell text…] }. */
function collect_(ctx, tz) {
  return collectRows_(ctx.sheet, ctx.display, ctx.headerIdx, { main: ctx.map.timestamp }, tz);
}

/**
 * Generic row reader. dateCols = { main: col, other: col } — "main" fills t / d,
 * any other key gets a 'yyyy-MM-dd' value of its own.
 */
function collectRows_(sheet, display, headerIdx, dateCols, tz) {
  const out = [];
  const first = headerIdx + 1;
  const n = display.length - first;
  if (n <= 0) return out;
  const raws = {};
  Object.keys(dateCols).forEach(function (k) {
    const c = dateCols[k];
    if (c !== undefined && c !== null) raws[k] = sheet.getRange(first + 1, c + 1, n, 1).getValues();
  });
  for (let i = first; i < display.length; i++) {
    const v = display[i];
    if (!v.some(function (c) { return String(c).trim() !== ''; })) continue;
    const row = { r: i + 1, t: 0, d: '', v: v };
    Object.keys(raws).forEach(function (k) {
      const dt = toDate_(raws[k][i - first][0], v[dateCols[k]]);
      const key = dt ? Utilities.formatDate(dt, tz, 'yyyy-MM-dd') : '';
      if (k === 'main') { row.t = dt ? dt.getTime() : 0; row.d = key; } else row[k] = key;
    });
    out.push(row);
  }
  return out;
}

function findHeaderRow_(values, detector) {
  let best = 0, bestScore = -1;
  const limit = Math.min(values.length, 15);
  for (let i = 0; i < limit; i++) {
    const score = Object.keys(detector(values[i])).length;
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

function detectByHeaders_(headers) { return matchHeaders_(headers, FIELD_ORDER, FIELDS, CONFIG.COLUMNS); }
function enqDetect_(headers) { return matchHeaders_(headers, ENQ_ORDER, ENQ_FIELDS, {}); }
function payDetect_(headers) { return matchHeaders_(headers, PAY_ORDER, PAY_FIELDS, CONFIG.PAYMENT_COLUMNS); }

/** Matches headings to fields: exact alias first, then whole words (minus exclusions), then relaxed. */
function matchHeaders_(headers, order, defs, overrides) {
  const norm = headers.map(normHeader_);
  const map = {}, used = {};
  Object.keys(overrides || {}).forEach(function (f) {
    const want = overrides[f];
    if (!want || !defs[f]) return;
    const i = norm.indexOf(normHeader_(want));
    if (i >= 0 && !used[i]) { map[f] = i; used[i] = true; }
  });
  const passes = [
    function (h, a) { return h === a; },
    function (h, a, def) { return hasWords_(h, a) && !excluded_(h, def); },
    function (h, a, def) { return def.relaxed && hasWords_(h, a) && !excluded_(h, { exclude: ['father', 'mother', 'parent', 'guardian'] }); }
  ];
  passes.forEach(function (test) {
    order.forEach(function (key) {
      if (map[key] !== undefined) return;
      const def = defs[key];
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
function parseAmount_(s) { const m = String(s == null ? '' : s).replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : 0; }

function isActive_(status) {
  const s = normVal_(status);
  return !s || !CONFIG.INACTIVE_STATUSES.some(function (x) { return s.indexOf(String(x).toLowerCase()) >= 0; });
}

/** 'yyyy-MM-dd' from a date picker → a Date at midnight (script time zone). */
function keyToDate_(key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : '';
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
      reason: String(x[11]), tab: String(x[12] || '')
    };
  });
}

// ── AMS data & assignments internals ──

/**
 * How a student is recognised across AMS imports (row numbers change, this
 * does not): Application No; else mobile + name; else name. The dashboard
 * page computes the same key.
 */
function studentKey_(appNo, mobile, name) {
  const a = String(appNo == null ? '' : appNo).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (a.length >= 3) return 'A:' + a;
  const m = String(mobile == null ? '' : mobile).replace(/\D/g, '');
  if (m.length >= 10) return 'M:' + m.slice(-10) + ':' + normVal_(name);
  return normVal_(name) ? 'N:' + normVal_(name) : '';
}
function pickAt_(row, i) { return i !== undefined && i !== null && i >= 0 ? String(row[i] == null ? '' : row[i]).trim() : ''; }

/** key → [{ ctx, r, cur: {name, appNo, mobile, course, branch, quota} }] for every AMS row. */
function amsIndex_(ctxs) {
  const index = {};
  ctxs.forEach(function (ctx) {
    for (let i = ctx.headerIdx + 1; i < ctx.display.length; i++) {
      const v = ctx.display[i];
      if (!v.some(function (c) { return String(c).trim() !== ''; })) continue;
      const cur = {};
      ['name', 'appNo', 'mobile', 'course', 'branch', 'quota'].forEach(function (f) { cur[f] = pick_(ctx, v, f); });
      const k = studentKey_(cur.appNo, cur.mobile, cur.name);
      if (!k) continue;
      (index[k] = index[k] || []).push({ ctx: ctx, r: i + 1, cur: cur });
    }
  });
  return index;
}

function getAssignSheet_(ss) {
  let sh = ss.getSheetByName(CONFIG.ASSIGN_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.ASSIGN_SHEET, ss.getSheets().length);
    sh.getRange(1, 1, 1, ASSIGN_HEADERS.length).setValues([ASSIGN_HEADERS]).setFontWeight('bold');
    sh.getRange(2, 1, 999, 11).setNumberFormat('@');          // keep application numbers exactly as typed
    sh.setFrozenRows(1);
  }
  return sh;
}

function readAssignments_(ss, tz) {
  const sh = ss.getSheetByName(CONFIG.ASSIGN_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, ASSIGN_HEADERS.length).getValues();
  const out = [];
  vals.forEach(function (x, i) {
    const key = String(x[0] || '').trim();
    if (!key) return;
    const when = x[11] instanceof Date ? x[11] : null;
    out.push({
      row: i + 2, key: key, appNo: String(x[1]), name: String(x[2]),
      to: { course: String(x[3]).trim(), branch: String(x[4]).trim(), quota: String(x[5]).trim() },
      was: { course: String(x[6]), branch: String(x[7]), quota: String(x[8]) },
      reason: String(x[9]), by: String(x[10]),
      t: when ? when.getTime() : 0, when: when ? Utilities.formatDate(when, tz, 'dd MMM yyyy, hh:mm a') : String(x[11])
    });
  });
  return out;
}

/** Removes assignments the AMS now agrees with. Returns how many were removed. */
function retireSynced_(ss, ctxs, assigns) {
  if (!assigns.length) return 0;
  const index = amsIndex_(ctxs);
  const done = assigns.filter(function (a) {
    const hit = index[a.key] && index[a.key][0];
    if (!hit) return false;
    return ['course', 'branch', 'quota'].every(function (f) { return !a.to[f] || same_(a.to[f], hit.cur[f]); });
  });
  if (!done.length) return 0;
  const sh = getAssignSheet_(ss);
  done.map(function (a) { return a.row; }).sort(function (x, y) { return y - x; }).forEach(function (r) { sh.deleteRow(r); });
  return done.length;
}

/** Keeps a hidden copy of the tab as it was before a full import. */
function backupTab_(ss, sheet) {
  const old = ss.getSheetByName(CONFIG.BACKUP_SHEET);
  if (old) ss.deleteSheet(old);
  const copy = sheet.copyTo(ss);
  copy.setName(CONFIG.BACKUP_SHEET);
  copy.hideSheet();
}

/** Writes a heading row and data rows; text stays text (application numbers keep leading zeros). */
function writeTable_(sheet, headerIdx, headers, data) {
  const width = headers.length;
  const rows = data.map(function (r) { const x = r.slice(0, width); while (x.length < width) x.push(''); return x; });
  sheet.getRange(headerIdx + 1, 1, 1, width).setValues([headers]).setFontWeight('bold');
  if (!rows.length) return;
  const range = sheet.getRange(headerIdx + 2, 1, rows.length, width);
  range.setNumberFormat('@');
  const dateCol = detectByHeaders_(headers).timestamp;
  if (dateCol !== undefined) sheet.getRange(headerIdx + 2, dateCol + 1, rows.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  range.setValues(rows);
}

function appendImportLog_(ss, row) {
  let sh = ss.getSheetByName(CONFIG.IMPORT_LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.IMPORT_LOG_SHEET, ss.getSheets().length);
    sh.getRange(1, 1, 1, IMPORT_HEADERS.length).setValues([IMPORT_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, IMPORT_HEADERS.length).setValues([row]);
}

function readImportLog_(ss, tz, limit) {
  const sh = ss.getSheetByName(CONFIG.IMPORT_LOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const n = Math.min(limit, sh.getLastRow() - 1);
  return sh.getRange(sh.getLastRow() - n + 1, 1, n, IMPORT_HEADERS.length).getValues().reverse().map(function (x) {
    const when = x[0] instanceof Date ? x[0] : null;
    return { t: when ? when.getTime() : 0, when: when ? Utilities.formatDate(when, tz, 'dd MMM yyyy, hh:mm a') : String(x[0]),
      by: String(x[1]), file: String(x[2]), mode: String(x[3]), tab: String(x[4]),
      rows: Number(x[5]) || 0, added: Number(x[6]) || 0, changed: Number(x[7]) || 0, removed: Number(x[8]) || 0, total: Number(x[9]) || 0 };
  });
}

// ── Enquiries internals ──

function enquiryTab_(ss) {
  return ss.getSheetByName(ENQ_TAB) || bestTab_(ss, enqDetect_, []);
}

function enquiryContext_() {
  const id = setting_('ENQUIRY_SHEET_ID');
  if (!id) throw new Error('The Enquiries sheet is not set up yet. In the master sheet use the menu Admissions Dashboard → Set up Enquiries sheet…');
  let ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) { throw new Error(friendlyOpenError_(e, 'Enquiries')); }
  const sheet = enquiryTab_(ss);
  const lastRow = Math.max(sheet.getLastRow(), 1), lastCol = Math.max(sheet.getLastColumn(), 1);
  const display = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const headerIdx = findHeaderRow_(display, enqDetect_);
  const headers = display[headerIdx].map(function (h) { return String(h).trim(); });
  return { ss: ss, sheet: sheet, display: display, headerIdx: headerIdx, headers: headers, map: enqDetect_(headers) };
}

function readEnquiries_(tz) {
  if (!setting_('ENQUIRY_SHEET_ID')) return { configured: false };
  try {
    const ctx = enquiryContext_();
    return {
      configured: true, url: ctx.ss.getUrl(), name: ctx.ss.getName(), sheetName: ctx.sheet.getName(), gid: ctx.sheet.getSheetId(),
      headers: ctx.headers, map: ctx.map,
      rows: collectRows_(ctx.sheet, ctx.display, ctx.headerIdx, { main: ctx.map.date, f: ctx.map.followUp }, tz)
    };
  } catch (e) {
    return { configured: true, error: String(e.message || e) };
  }
}

function nextEnquiryId_(ctx) {
  let max = 0;
  if (ctx.map.id !== undefined) {
    for (let i = ctx.headerIdx + 1; i < ctx.display.length; i++) {
      const m = String(ctx.display[i][ctx.map.id]).match(/(\d+)\s*$/);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return 'ENQ-' + ('000' + (max + 1)).slice(-4);
}

/** Writes the standard headings (or adds missing ones), dropdowns and formatting. */
function prepareEnquiryTab_(ss) {
  let sh = ss.getSheetByName(ENQ_TAB);
  if (!sh) {
    const first = ss.getSheets()[0];
    if (ss.getSheets().length === 1 && first.getLastRow() === 0) { sh = first; sh.setName(ENQ_TAB); }
    else {
      const best = bestTab_(ss, enqDetect_, []);
      const score = best.getLastRow() ? Object.keys(enqDetect_(best.getRange(1, 1, 1, Math.max(best.getLastColumn(), 1)).getDisplayValues()[0])).length : 0;
      sh = score >= 3 ? best : ss.insertSheet(ENQ_TAB);
    }
  }
  const lastCol = sh.getLastColumn();
  let headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0] : [];
  if (!headers.some(function (h) { return String(h).trim(); })) {
    headers = ENQ_HEADERS.slice();
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const map = enqDetect_(headers);
    const add = ['id', 'status', 'followUp', 'handledBy', 'remarks', 'updated']
      .filter(function (k) { return map[k] === undefined; })
      .map(function (k) { return ENQ_FIELDS[k].label; });
    if (add.length) {
      sh.getRange(1, headers.length + 1, 1, add.length).setValues([add]);
      headers = headers.concat(add);
    }
  }
  const map = enqDetect_(headers);
  const width = headers.length;
  const rows = Math.max(1000, sh.getLastRow() + 500);
  sh.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#f1f3f4').setWrap(true).setVerticalAlignment('middle');
  sh.setFrozenRows(1);
  const col = function (k) { return map[k] !== undefined ? sh.getRange(2, map[k] + 1, rows - 1, 1) : null; };
  const list = function (values) { return SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(true).build(); };
  if (col('status')) col('status').setDataValidation(list(CONFIG.ENQUIRY_STATUSES));
  if (col('source')) col('source').setDataValidation(list(CONFIG.ENQUIRY_SOURCES));
  // Course / department dropdowns from the admissions data and the seat matrix.
  try {
    const courses = {}, depts = {};
    const ctxs = getContexts_();
    const tz = tz_(ctxs[0].ss);
    ctxs.forEach(function (ctx) {
      collect_(ctx, tz).forEach(function (x) {
        const c = pick_(ctx, x.v, 'course'), b = pick_(ctx, x.v, 'branch');
        if (c && !courses[normVal_(c)]) courses[normVal_(c)] = c;
        if (b && !depts[normVal_(b)]) depts[normVal_(b)] = b;
      });
    });
    (readSeatMatrix_(ctxs[0].ss) || []).forEach(function (s) {
      if (s.course && !courses[normVal_(s.course)]) courses[normVal_(s.course)] = s.course;
      if (s.branch && !depts[normVal_(s.branch)]) depts[normVal_(s.branch)] = s.branch;
    });
    const vals = function (o) { return Object.keys(o).map(function (k) { return o[k]; }).sort().slice(0, 450); };
    if (col('course') && vals(courses).length) col('course').setDataValidation(list(vals(courses)));
    if (col('department') && vals(depts).length) col('department').setDataValidation(list(vals(depts)));
  } catch (e) { /* admissions not readable from here — dropdowns are optional */ }
  ['mobile', 'altPhone', 'marks'].forEach(function (k) { if (col(k)) col(k).setNumberFormat('@'); });
  if (col('date')) col('date').setNumberFormat('dd/mm/yyyy hh:mm');
  if (col('updated')) col('updated').setNumberFormat('dd/mm/yyyy hh:mm');
  if (col('followUp')) col('followUp').setNumberFormat('dd/mm/yyyy').setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(true).build());
  if (col('remarks')) col('remarks').setWrap(true);
  const widths = { id: 90, date: 130, name: 180, mobile: 120, altPhone: 140, email: 200, course: 130, department: 170, city: 130, school: 170, marks: 110, source: 110, status: 120, followUp: 110, handledBy: 160, remarks: 280, updated: 130 };
  Object.keys(widths).forEach(function (k) { if (map[k] !== undefined) sh.setColumnWidth(map[k] + 1, widths[k]); });
  return sh;
}

// ── Payments internals ──

function paymentTab_(ss) {
  const name = setting_('PAYMENT_TAB');
  if (name) { const s = ss.getSheetByName(name); if (s) return s; }
  return bestTab_(ss, payDetect_, []);
}

function readPayments_(tz) {
  const id = setting_('PAYMENT_SHEET_ID');
  if (!id) return { configured: false };
  try {
    const ss = SpreadsheetApp.openById(id);
    const sh = paymentTab_(ss);
    const base = { configured: true, url: ss.getUrl(), name: ss.getName(), sheetName: sh.getName(), gid: sh.getSheetId(), headers: [], map: {}, rows: [] };
    const lr = sh.getLastRow(), lc = sh.getLastColumn();
    if (lr < 1 || lc < 1) return base;
    const display = sh.getRange(1, 1, lr, lc).getDisplayValues();
    const hi = findHeaderRow_(display, payDetect_);
    base.headers = display[hi].map(function (h) { return String(h).trim(); });
    base.map = payDetect_(base.headers);
    base.headerRow = hi + 1;
    base.rows = collectRows_(sh, display, hi, { main: base.map.date }, tz);
    return base;
  } catch (e) {
    return { configured: true, error: friendlyOpenError_(e, 'Payments') };
  }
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

// ─────────────────────────── 11. EMAIL REPORTS ─────────────────────────────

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
  const ctxs = getContexts_();
  const ss = ctxs[0].ss;
  const tz = tz_(ss);
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const from = period === 'week' ? mondayKey_(today) : today;
  const inRange = function (d) { return d && d >= from && d <= today; };
  const canon = {};
  const label = function (f, raw) {
    const k = f + ':' + normVal_(raw);
    if (!canon[k]) canon[k] = raw;
    return canon[k];
  };
  const quotas = {}, byCourse = {}, byBranch = {};
  const assigned = {};
  readAssignments_(ss, tz).forEach(function (a) { assigned[a.key] = a.to; });
  let total = 0;
  ctxs.forEach(function (ctx) {
    collect_(ctx, tz).forEach(function (x) {
      if (!inRange(x.d)) return;
      if (!isActive_(pick_(ctx, x.v, 'status'))) return;
      const to = assigned[studentKey_(pick_(ctx, x.v, 'appNo'), pick_(ctx, x.v, 'mobile'), pick_(ctx, x.v, 'name'))] || {};
      const q = label('q', to.quota || pick_(ctx, x.v, 'quota') || 'Not specified');
      const c = label('c', to.course || pick_(ctx, x.v, 'course') || 'Not specified');
      const b = label('b', to.branch || pick_(ctx, x.v, 'branch') || '—');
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
  });
  // Enquiries and payments in the same period (when those sheets are connected).
  let enq = null, pay = null;
  const e = readEnquiries_(tz);
  if (e.configured && !e.error) {
    enq = { total: 0, byDept: {} };
    e.rows.forEach(function (x) {
      if (!inRange(x.d)) return;
      enq.total++;
      const dpt = e.map.department !== undefined ? String(x.v[e.map.department]).trim() || 'Not specified' : 'All';
      enq.byDept[label('d', dpt)] = (enq.byDept[label('d', dpt)] || 0) + 1;
    });
  }
  const p = readPayments_(tz);
  if (p.configured && !p.error && (p.map.amount !== undefined || p.map.advance !== undefined)) {
    const col = p.map.amount !== undefined ? p.map.amount : p.map.advance;
    pay = { total: 0, count: 0 };
    p.rows.forEach(function (x) { if (inRange(x.d)) { pay.total += parseAmount_(x.v[col]); pay.count++; } });
  }
  return { from: from, to: today, total: total, quotas: quotas, byCourse: byCourse, byBranch: byBranch, enq: enq, pay: pay, ss: ss };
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
  if (s.enq) {
    const depts = Object.keys(s.enq.byDept).sort(function (a, b) { return s.enq.byDept[b] - s.enq.byDept[a]; });
    html += '<p style="margin:0 0 6px"><b>' + s.enq.total + ' new enquiries</b>' + (depts.length ? ' — ' + depts.map(function (d) { return escHtml_(d) + ' ' + s.enq.byDept[d]; }).join(', ') : '') + '</p>';
  }
  if (s.pay) html += '<p style="margin:0 0 16px"><b>₹' + Math.round(s.pay.total).toLocaleString('en-IN') + ' collected</b> in ' + s.pay.count + ' payment' + (s.pay.count === 1 ? '' : 's') + '</p>';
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
