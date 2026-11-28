# Admissions Dashboard

One live dashboard for the admission office's three Google Sheets. It runs as a Google Apps Script attached to the admission master sheet, so it always reads the current data. Nothing is copied to another server.

| Sheet | What the dashboard does with it | Access needed |
|---|---|---|
| **1. Admission master** (fed by the Google Form) | Live counts per course, branch and quota; student list; move students Management ↔ Merit or to another course / branch (every move logged) | Owner / Editor |
| **2. Enquiries** (phone and walk-in calls) | Add enquiries, set follow-up dates, update status, see which enquiries became admissions, conversion by department | Owner / Editor (created for you) |
| **3. Payments** (accounts office: advance and fee amounts) | Collections today / this week, by description and by course, each payment matched to the student, list of admitted students with no payment yet | **Viewer is enough**: it is only read |

**Dashboard tabs:** Overview · Admitted students · Enquiries · Payments · Reports · Movement log

New Google Form submissions, new enquiries and new payment rows show up within a minute. An open dashboard re-checks the sheets every 60 seconds. The **Refresh** button checks immediately.

To preview the dashboard with **sample data**, open `apps-script/Index.html` in a browser (double-click it).

---

## Files

```
apps-script/
  Code.gs           server side: reads the sheets, moves students, enquiries, payments, reports, emails
  Index.html        the dashboard page
  appsscript.json   project settings (time zone Asia/Kolkata, web-app defaults)
```

---

## Setup

### Step 1: Turn the uploaded Excel file into a real Google Sheet

The master file is an uploaded Excel (.xlsx) file. Apps Script and Google Forms only work with real Google Sheets.

1. Open the master file from Google Drive.
2. **File → Save as Google Sheets.** Google creates a converted copy **in the same Drive folder** and opens it. The original .xlsx stays untouched.
3. Rename the copy if you like (e.g. *Admission Master 2026*). From now on, use this copy.
4. Optional, to avoid confusion: move the old .xlsx into an *Archive* folder.

**Connect the Google Form to the new sheet:** open the form → **Responses** tab → **⋮ → Select response destination → Select existing spreadsheet** → choose the new Google Sheet. Google adds a tab called *Form Responses 1*, and new submissions go there. Step 4 shows how to read both the old records and the new form tab together.

### Step 2: Add the script

1. In the new Google Sheet: **Extensions → Apps Script**.
2. Open `Code.gs` in the editor, delete what is there, and paste the contents of `apps-script/Code.gs`.
3. Click **+ → HTML**, name it `Index` (exactly), and paste the contents of `apps-script/Index.html`.
4. **Project Settings (⚙) → tick "Show appsscript.json manifest file in editor"**, then paste `apps-script/appsscript.json` into that file.
5. Click **Save** (💾), then reload the Google Sheet. A menu called **Admissions Dashboard** appears.

The first time you use the menu, Google asks for permission. Because this is your own script, it shows "Google hasn't verified this app". Click **Advanced → Go to … (unsafe)** → **Allow**.

### Step 3: Check the columns

**Admissions Dashboard → Check column mapping.** Course, Branch, Quota, Date and Student Name should each point at the right column. If one is wrong, type its exact heading in `CONFIG.COLUMNS` at the top of `Code.gs`.

### Step 4: Old records + Form Responses (if you linked the form)

**Admissions Dashboard → Choose admission tabs…** and type both tab names, for example `Sheet1, Form Responses 1`. The dashboard reads them as one list, and moves are written back to whichever tab the student is in. Each tab can have its own column order.

### Step 5: Set up the Enquiries sheet

1. Open the master sheet's folder in Google Drive and click **New → Google Sheets**. Name it *Admission Enquiries* and copy its link.
2. In the master sheet: **Admissions Dashboard → Set up Enquiries sheet…** and paste the link. If you leave the box empty, a new sheet is created in your My Drive instead (move it to the folder afterwards).
3. The sheet gets these columns, with dropdowns for course, department, source and status:

   `Enquiry ID · Date · Student Name · Mobile · Parent / Alternate Number · Email · Course Interested · Department Interested · City / District · School / Board · 12th Marks / Cut-off · Source · Status · Next Follow-up · Handled By · Remarks · Last Updated`

4. Share it as **Editor** with the front-office staff who take phone calls. They can type directly in the sheet, or use the dashboard's **+ New enquiry** button.

If you already keep enquiries in a sheet, paste that link instead. Existing rows are kept, and missing columns (Enquiry ID, Status, Next Follow-up, Handled By, Remarks, Last Updated) are added at the end.

### Step 6: Connect the Payments sheet (view-only is fine)

**Admissions Dashboard → Connect Payments sheet…**, paste the link, and pick the tab that lists the payments if asked. The dashboard shows which columns it found (date, receipt no, application no, name, description, mode, amount, advance, balance).

* Payments are matched to admitted students by **Application No**, then **Mobile**, then **Name**. A name-only match is used only when the name is unique and the course agrees. Every payment shows how it was matched.
* The dashboard never writes to this sheet.
* The account running the dashboard needs at least **Viewer** access to it.

### Step 7: A link of its own (recommended)

1. In the Apps Script editor: **Deploy → New deployment → ⚙ → Web app**.
2. **Execute as:** *Me*. **Who has access:** *Only myself* (the safest choice for the Dean alone).
3. **Deploy**, and bookmark the **Web app URL**. It also works on a phone.

After any later change to the code, use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.

---

## Day-to-day use

**Admissions:** filter by date, course, branch, quota or search. Click any course or branch bar to drill down. Tick students and **Move selected…** to change quota, course or branch. The dialog warns when a move would take a quota over its intake (needs the Seat Matrix, below).

**Enquiries:**
* The **Follow-ups due** tile (and the number on the Enquiries tab) shows calls that are due today or overdue. Click it to see the list.
* Click an enquiry to call it, open WhatsApp, change its status, set the next follow-up (Tomorrow / In 3 days / Next week), or add a note. Notes are added with the date and never overwrite earlier notes.
* An enquiry counts as having **become an admission** when its mobile (or parent number, or email) matches an admitted student. Nobody has to update it by hand.
* **+ New enquiry** warns if the number has enquired before, or already belongs to an admitted student.

**Payments:** collections for any period, totals by description (Advance, Tuition fee …) and by course. **Admitted – no payment** lists students to chase. **Not matched** lists payments that couldn't be tied to a student, usually a missing or mistyped application number.

**Reports:** **Today** and **This week** give the daily and weekly report: admissions course-wise and branch-wise, day-wise, enquiries by department, fee collection, and the student list. **Course-wise** / **Branch-wise** let you pick one course or branch. Each report can be printed or saved as PDF, downloaded as CSV, or saved as a new Google Sheet.

**Emails:** **Turn on automatic daily & weekly emails** sends a summary every evening (default 7 pm) and every Saturday. The summary covers admissions by course and branch, the number of new enquiries, and the amount collected.

---

## Seats and vacancies (optional)

**Admissions Dashboard → Create Seat Matrix tab** lists every course / branch / quota. Type the sanctioned seats in **Intake**. To give one total for a branch instead of per quota, leave **Quota** empty on that row. The dashboard then shows seats filled, vacant and % filled.

---

## Settings (top of Code.gs)

| Setting | What it does |
|---|---|
| `INSTITUTION_NAME` | Printed at the top of every report and email |
| `COLUMNS` / `PAYMENT_COLUMNS` | Exact headings, only if a column is detected wrongly |
| `ENQUIRY_STATUSES`, `ENQUIRY_SOURCES` | Dropdown choices in the Enquiries sheet and dashboard |
| `QUOTA_OPTIONS` | Quotas offered in the Move dialog, besides those already in the sheet |
| `INACTIVE_STATUSES` | Admission status words that mean "not admitted any more" (cancelled, withdrawn, …) |
| `EDITORS` | Emails allowed to move students (empty = anyone who can open the dashboard) |
| `REPORT_EMAILS`, `REPORT_HOUR` | Who gets the automatic emails, and when |

The Enquiries / Payments links and the admission tab list are saved by the menu, so you don't need to edit code for them.

---

## Who can see what

* **Dean only:** web app with *Execute as: Me* and *Who has access: Only myself*.
* **Office staff too:** *Who has access: Anyone within [your college domain]*, and list the people allowed to move students in `EDITORS`. Everyone else can view but not move. Staff can add and update enquiries.
* Front-office staff who only handle enquiries can simply be given the Enquiries sheet, without the dashboard.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No *Admissions Dashboard* menu | Reload the sheet; make sure the code was saved in **this** sheet's Extensions → Apps Script |
| "Could not open the master sheet" | The file is still .xlsx — see Step 1 |
| New form entries don't appear | The form writes to *Form Responses 1*: add it with **Choose admission tabs…** (Step 4) |
| Payments tab says it can't open the sheet | Ask the accounts office to share it with your account (Viewer) |
| Many payments "Not matched" | Ask accounts to record the Application No (or student mobile) on each receipt |
| A section is missing (e.g. no branch chart) | That column wasn't found — run *Check column mapping* |
| Code changes don't show in the web-app link | Deploy a **new version** (Step 7) |
