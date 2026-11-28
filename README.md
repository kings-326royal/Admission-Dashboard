# Admissions Dashboard

A live dashboard for the admission master sheet (fed by the Google Form). It runs as a Google Apps Script attached to the sheet, so it always reads the current data. Nothing is copied to another server.

**What the Dean can do**

| Need | Where |
|---|---|
| Admissions per course and per branch, Merit vs Management split, seats filled / vacant | **Overview** tab (click any course or branch to drill down) |
| Choose and search courses, branches, quotas, dates; search by name, application no., mobile | Filter row above Overview and Students |
| See the admitted student list, open any student's full form entry | **Admitted students** tab |
| Move students Management ↔ Merit, or to another course / branch (one or many at once) | **Move** button on a row, or tick several rows → **Move selected…** |
| Course-wise / branch-wise report, today's report, this week's report, any date range | **Reports** tab → Print / Save as PDF, Download CSV, or Save to Google Sheets |
| Audit trail of every move (who, when, from → to, reason) | **Movement log** tab (also saved in the sheet tab *Dashboard Movement Log*) |
| Daily and weekly summary by email | Sheet menu **Admissions Dashboard → Turn on automatic daily & weekly emails** |

New Google Form submissions show up within a minute. An open dashboard re-checks the sheet every 60 seconds and redraws only when something changed. The **Refresh** button checks immediately.

---

## Files

```
apps-script/
  Code.gs           server side: reads the sheet, moves students, reports, emails
  Index.html        the dashboard page
  appsscript.json   project settings (time zone Asia/Kolkata, web-app defaults)
```

To preview the dashboard with **sample data**, open `apps-script/Index.html` in a browser (double-click it).

---

## Setup (about 10 minutes)

### 1. Make sure the master file is a Google Sheet

Apps Script only works with native Google Sheets. If the file name shows an **.XLSX** badge, open it and choose **File → Save as Google Sheets**, then use that new copy from here on. If the Google Form wrote into the old file, re-link it: in the form, go to **Responses → ⋮ → Select response destination** and pick the new sheet.

### 2. Add the script to the sheet

1. In the master sheet: **Extensions → Apps Script**.
2. Open `Code.gs` in the editor, delete what is there, and paste the contents of `apps-script/Code.gs`.
3. Click **+ → HTML**, name it `Index` (exactly), and paste the contents of `apps-script/Index.html`.
4. Optional, but it sets the time zone: **Project Settings (⚙) → tick "Show appsscript.json manifest file in editor"**, then paste `apps-script/appsscript.json` into that file.
5. Click **Save** (💾).

### 3. First run

1. Reload the sheet. A new menu, **Admissions Dashboard**, appears after a few seconds.
2. Choose **Admissions Dashboard → Check column mapping**. Google asks for permission the first time. Because this is your own script, it shows "Google hasn't verified this app": click **Advanced → Go to … (unsafe)** → **Allow**.
3. Check the list it shows: Course, Branch, Quota, Date and Student Name should each point at the right column. If one is wrong, see *Column mapping* below.
4. Choose **Admissions Dashboard → Open dashboard**.

### 4. A link of its own (recommended)

To open the dashboard as a normal web page you can bookmark or open on a phone:

1. In the Apps Script editor: **Deploy → New deployment → ⚙ → Web app**.
2. **Execute as:** *Me*. **Who has access:** *Only myself* (the safest choice for the Dean alone).
3. **Deploy**, and copy the **Web app URL**.

After any later change to the code, use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.

To give colleagues access as well, see *Who can see and move students*.

---

## Column mapping

Columns are found by their headings: "Course" / "Programme", "Branch" / "Department", "Quota" / "Admission Type" / "Admission Category", "Timestamp" / "Date of Admission", and so on. The header row may sit below title rows. If the quota heading is unusual, the column is also recognised by values such as *Management*, *Merit* or *GQ / MQ*.

If a column is picked up wrongly, type its exact heading at the top of `Code.gs`:

```js
COLUMNS: {
  quota: 'Type of Admission',
  branch: 'Department Allotted',
  ...
}
```

Other settings in the same `CONFIG` block:

| Setting | What it does |
|---|---|
| `INSTITUTION_NAME` | Printed at the top of every report |
| `SHEET_GID` / `SHEET_NAME` | Which tab holds the admissions (defaults to the tab in the link you shared, `gid=490012714`; if that tab isn't found, it picks the tab that looks most like an admission register) |
| `QUOTA_OPTIONS` | Quotas offered in the Move dialog, in addition to the ones already in the sheet |
| `INACTIVE_STATUSES` | Status words that mean "not admitted any more" (cancelled, withdrawn, …). Those rows are left out of the counts but can be shown with the status filter |
| `EDITORS` | Emails allowed to move students (empty = anyone who can open the dashboard) |
| `REPORT_EMAILS`, `REPORT_HOUR` | Who gets the automatic emails, and at what hour |
| `AUTO_REFRESH_SECONDS` | How often an open dashboard re-checks the sheet |

---

## Seats and vacancies (optional)

Choose **Admissions Dashboard → Create Seat Matrix tab**. It creates a *Seat Matrix* tab listing every course / branch / quota found in the data. Type the sanctioned seats in the **Intake** column. To give one total for a branch instead of per quota, leave **Quota** empty on that row.

The dashboard then shows seats filled, vacant and % filled per course and branch. The Move dialog warns when a move would take a quota over its intake.

---

## How moving students works

* The new value is written straight into the master sheet: the Quota, Course and/or Branch cell of that student's row.
* Before writing, each row is re-checked against what the dashboard showed. If someone edited or re-sorted the sheet in the meantime, that student is skipped (with a message) instead of a wrong row being changed.
* Every move is appended to the *Dashboard Movement Log* tab: time, who, sheet row, student, application no., from → to, and the reason typed.
* Only those three cells change. The rest of the form response stays as submitted.

---

## Who can see and move students

* **Only the Dean:** deploy with *Execute as: Me* and *Who has access: Only myself* (step 4).
* **Office staff too:** deploy with *Who has access: Anyone within [your college domain]* and list the people allowed to move students in `EDITORS`. Everyone else can view but not move. With *Execute as: Me*, all edits are made through your account. The log records the signed-in person's email when everyone is on the same Google Workspace domain.
* Opening the dashboard from the sheet's menu works for anyone who can edit the sheet.

---

## Reports

* **Today** and **This week** buttons give the daily and weekly totals (course-wise, branch-wise, day-wise, and the student list).
* **Course-wise** / **Branch-wise**: choose a single course or branch for an individual report, or leave *All* for the full breakdown.
* **Print / Save as PDF** prints only the report. **Download CSV** opens in Excel. **Save to Google Sheets** creates a new spreadsheet in your Drive and gives a PDF download link.
* From the *Admitted students* tab, **Make report** turns the current filters into a report.

## Daily and weekly emails

**Admissions Dashboard → Turn on automatic daily & weekly emails** sends a summary every evening (at `REPORT_HOUR`, default 7 pm) and a week-to-date summary every Saturday. Use **Email today's report now** to test it.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No *Admissions Dashboard* menu | Reload the sheet; make sure the code was saved in **this** sheet's Extensions → Apps Script |
| "Could not open the master sheet" | The file is probably still .xlsx — see step 1 |
| A section is missing (e.g. no branch chart) | That column wasn't found. Run *Check column mapping* and set `COLUMNS` |
| Dates look wrong | The sheet's time zone is under File → Settings. Text dates are read day-first (dd/mm/yyyy) |
| Changes to the code don't show in the web-app link | Deploy a **new version** (step 4) |
