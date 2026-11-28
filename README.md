# Admissions Dashboard

One live dashboard **web page** for the Dean of Admissions. It runs on Google Apps Script, attached to the admission master sheet:
* it opens as its own page at a `script.google.com/macros/s/…/exec` link, full screen on a laptop or phone
* only your Google account can open it
* nothing is copied to another server

| Data | Where it comes from | What the dashboard does | Access needed |
|---|---|---|---|
| **1. Admissions** | The college **AMS** (ERP): staff enter students there, and the data is imported into the master Google Sheet | Counts per course, branch and quota; student list; move or assign students between Management ↔ Merit, courses and branches; reports | Owner / Editor |
| **2. Enquiries** | Phone and walk-in calls, logged by front-office staff | Add enquiries, follow-up dates and status, conversion to admissions by department | Owner / Editor (created for you) |
| **3. Payments** | The accounts office's Google Sheet (advance and fee amounts) | Collections by day, week, description and course; each payment matched to the student; students with no payment yet | **Viewer is enough**: it is only read |

**Dashboard tabs:** Overview · **Departments** · Admitted students · Enquiries · Payments · Reports · Assignments

* **Overview:** admissions at a glance (Merit / Management split, today, last 7 days, seats filled), plus one tile per source: enquiries today and follow-ups due, fees collected today, moves waiting for the AMS, and departments that are full or almost full.
* **Departments:** one sortable row per department, combining every source:

  `Intake · Admitted · Merit · Management · Vacant · Filled % · Enquiries · Conversion · Follow-ups · Collected · Not paid · Waiting for AMS`

  * One-click sorts: *Most admitted*, *Most vacant seats*, *Most enquiries*, *Lowest conversion*, *Most fees pending*, *Waiting for AMS*.
  * Smart flags on each department: *Full*, *Almost full*, *Over intake*, *Low conversion*, *Follow-ups overdue*.
  * Click a department to see its figures, follow-ups due, unpaid students and moves waiting for the AMS. From there, jump to its students, its enquiries or a department report.

To preview the dashboard with **sample data**, open `apps-script/Index.html` in a browser.

---

## How the AMS data and the dashboard work together

```
 AMS (ERP)  ──export──▶  "Import from AMS"  ──▶  AMS data tab in the master sheet   (never edited by the dashboard)
                                                         │
 Dean moves / assigns a student in the dashboard ──▶  "Dashboard Assignments" tab   (kept through every import)
                                                         │
                         dashboard shows  =  AMS data  +  assignments on top
                                                         │
          "Waiting for AMS update" list  ──▶  office updates the AMS  ──▶  next import  ──▶  item clears by itself
```

* **The AMS stays the master record.** The dashboard never edits the imported AMS data, so a new import can't overwrite anything the Dean decided.
* **Moves and assignments** (Management → Merit, another course or branch) are saved in the *Dashboard Assignments* tab, matched by **Application No**. They show everywhere in the dashboard (counts, lists, reports, emails), marked "AMS: old value" until the AMS catches up.
* **Assignments → Waiting for AMS update** lists every move the AMS doesn't show yet. **Download list for AMS** gives the office a sheet of changes to enter. Once a later import shows the same value, the item leaves the list on its own.
* **Undo** puts a student back to what the AMS says. Every move and undo is in **Movement history**, and in the *Dashboard Movement Log* tab.

---

## Files

```
apps-script/
  Code.gs           server side: AMS import, assignments, enquiries, payments, reports, emails
  Index.html        the dashboard page
  appsscript.json   project settings (time zone Asia/Kolkata, web-app defaults)
```

---

## Setup

### Step 1: Turn the uploaded Excel file into a real Google Sheet

1. Open the master file from Google Drive.
2. **File → Save as Google Sheets.** Google creates a converted copy **in the same Drive folder** and opens it. The original .xlsx stays untouched.
3. Rename the copy (e.g. *Admission Master 2026*) and use it from now on. Move the old .xlsx into an *Archive* folder to avoid confusion.

### Step 2: Add the script

1. In the new Google Sheet: **Extensions → Apps Script**.
2. Open `Code.gs` in the editor, delete what is there, and paste the contents of `apps-script/Code.gs`.
3. Click **+ → HTML**, name it `Index` (exactly), and paste the contents of `apps-script/Index.html`.
4. **Project Settings (⚙) → tick "Show appsscript.json manifest file in editor"**, then paste `apps-script/appsscript.json`.
5. Optional: at the top of `Code.gs`, set `AMS_NAME` to what your ERP is called, and `INSTITUTION_NAME`.
6. **Save**, then reload the Google Sheet. A menu called **Admissions Dashboard** appears. The first time, Google asks for permission ("Google hasn't verified this app" → **Advanced → Go to … → Allow**). That's normal for your own script.

### Step 3: Check the columns

**Admissions Dashboard → Check column mapping.** Application No, Student Name, Course, Branch, Quota and Date should each point at the right AMS column. If one is wrong, type its exact heading in `CONFIG.COLUMNS` at the top of `Code.gs`.

**The Application No column matters most.** It is how a student is recognised from one import to the next. Without it the dashboard falls back to mobile + name.

### Step 4: Publish the dashboard as a web page ← this gives you the dashboard link

Until this step, the dashboard only opens as a pop-up inside Google Sheets. Do this once:

1. In the Apps Script editor (Extensions → Apps Script), top right: **Deploy → New deployment**.
2. Click the ⚙ next to "Select type" and choose **Web app**.
3. **Execute as:** *Me*. **Who has access:** *Only myself*.
4. **Deploy**, allow access, and copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`).
5. Open that link in Chrome and **bookmark it**, or on a phone use *Add to Home screen*. This is your dashboard web page.

From then on, the sheet menu **Admissions Dashboard → Open dashboard (web page)** always shows the link. When the dashboard is opened inside the sheet, it shows an **Open as web page ↗** button.

After a code change: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The link stays the same. Use "New version" each time; a *new deployment* would create a different link.

### Step 5: Enquiries sheet

1. In the master sheet's Drive folder: **New → Google Sheets**, name it *Admission Enquiries*, and copy its link.
2. **Admissions Dashboard → Set up Enquiries sheet…** and paste the link (or leave it empty to create one in My Drive).
3. Share it as **Editor** with the front-office staff who take calls.

### Step 6: Payments sheet (view-only is fine)

**Admissions Dashboard → Connect Payments sheet…**, paste the link, and pick the tab with the payments. Payments are matched to students by Application No, then mobile, then name (a name-only match also needs the course to agree).

---

## Bringing in AMS data

**Import from AMS** (top of the dashboard):

1. In the AMS, export the admitted-student list as **Excel or CSV**.
2. Click **Import from AMS** and choose the file. Title rows above the column headings are skipped. If the workbook has several sheets, the one with the data is picked (you can change it).
3. Choose what the file contains:
   * **All students** replaces the current AMS data. The previous data is kept in a hidden *AMS Previous Import* tab, so nothing is lost by mistake.
   * **Only new or changed students** adds new students and updates existing ones by Application No. Everyone else stays as they are, and blank cells in the file never erase existing data.
4. Before you confirm, the preview shows how many students are new, changed, unchanged or missing, which columns were recognised, and which dashboard moves the AMS now confirms. It warns if a "full" file is missing many students.
5. **Import.** Application numbers keep their leading zeros. Every import is listed under **Assignments → AMS imports** and in the *AMS Import Log* tab.

Pasting an AMS export straight into the AMS data tab also works. The dashboard reads it the same way, and moves are still kept.

---

## Day-to-day use

* **Admissions:** filter by date, course, branch, quota or search. Click any course or branch to drill down. Tick students and **Move selected…** to assign a new quota, course or branch. A seat check warns when a quota would go over its intake (needs the Seat Matrix tab).
* **Assignments:** the waiting list for the AMS operator, the full movement history, and the import history.
* **Enquiries:** follow-ups due and overdue, Call / WhatsApp, status and notes, and conversion to admissions (matched by mobile, so nobody has to mark it by hand).
* **Payments:** collections today, this week, by description and by course; admitted students with no payment; payments that couldn't be matched.
* **Reports:** Today / This week / Course-wise / Branch-wise. They include enquiries and fee collection, and can be printed, saved as PDF, downloaded as CSV, or saved as a Google Sheet.
* **Emails:** **Turn on automatic daily & weekly emails** sends a summary every evening and on Saturdays.

---

## Settings (top of Code.gs)

| Setting | What it does |
|---|---|
| `AMS_NAME` | What your ERP is called on buttons and labels (default "AMS") |
| `INSTITUTION_NAME` | Printed on reports and emails |
| `COLUMNS` / `PAYMENT_COLUMNS` | Exact headings, only if a column is detected wrongly |
| `QUOTA_OPTIONS` | Quotas offered in the Move dialog, besides those in the data |
| `INACTIVE_STATUSES` | Status words that mean "not admitted any more" (cancelled, withdrawn, …) |
| `EDITORS` | Emails allowed to move students and import AMS data (empty = anyone who can open the dashboard) |
| `ENQUIRY_STATUSES`, `ENQUIRY_SOURCES` | Dropdown choices for enquiries |
| `REPORT_EMAILS`, `REPORT_HOUR` | Who gets the automatic emails, and when |

---

## Tabs the dashboard adds to the master sheet

| Tab | Purpose |
|---|---|
| Dashboard Assignments | Moves made in the dashboard that sit on top of the AMS data (one row per student) |
| Dashboard Movement Log | Every move and undo, with who, when and why |
| AMS Import Log | Every import: file, type, new / changed / removed counts |
| AMS Previous Import (hidden) | The data as it was before the last full import |
| Seat Matrix (optional) | Sanctioned intake per course / branch / quota |

Don't rename these tabs. Editing the Assignments tab by hand is possible but rarely needed: use Move and Undo in the dashboard.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No *Admissions Dashboard* menu | Reload the sheet; make sure the code was saved in **this** sheet's Extensions → Apps Script |
| "Could not open the master sheet" | The file is still .xlsx — see Step 1 |
| Import says no name / application column | The export's first rows must contain the column headings |
| A move disappeared after an import | It didn't: if the student is no longer in the AMS data it's flagged under *Waiting for AMS update* as "No longer in the AMS data" |
| Many payments "Not matched" | Ask accounts to record the Application No on each receipt |
| Code changes don't show in the web-app link | Deploy a **new version** (Step 4) |
| The dashboard opens inside Google Sheets, not as a web page | Publish it once (Step 4), then use the web-app link or **Open dashboard (web page)** |
| The menu doesn't show the web page link | Paste the Web app URL into `WEB_APP_URL` at the top of Code.gs |
