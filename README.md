# Admission 2027: dashboard web page

A single web page for the Dean of Admissions:
* enter students straight into each department's seats (Management, NRI, Merit, TFW), with the seat numbers from *Admission Master 2027* already filled in
* pick students by name from the college AMS
* see the statistics and download the reports

No Google Sheets, no Excel link, no browser extensions.

| File | What it is |
|---|---|
| `index.html` | The dashboard page |
| `Start Admission Dashboard.command` | Double-click this to open the dashboard with the AMS applicants |
| `ams_helper.py` | The small helper the double-click starts (reads the AMS for the page) |

---

## Opening the dashboard

**With AMS applicants (normal use).** Double-click **Start Admission Dashboard** in this folder. A Terminal window opens and the dashboard opens in your browser at **http://127.0.0.1:8765**. Keep the Terminal window open while you work, and close it when you're done.

* **The first time**, the Terminal asks for the **AMS access key**. Paste it and press Enter; nothing shows while you paste. The helper checks the key with the AMS and saves it in `~/.admission-dashboard/ams-key`, which only your Mac user account can read. It never goes into the web page or this folder.
* **To change the key later**, open Terminal in this folder and run `python3 ams_helper.py --new-key`.
* **If macOS refuses to open the file**, right-click it, choose **Open**, then **Open** again.

**Without the AMS.** Double-click `index.html`. Everything works except picking names from the AMS.

**Why a helper is needed.** The AMS does not allow web pages to read it directly, and its access key must not be placed inside a web page. The helper runs only on this computer. Other computers and other websites can't reach it, and it serves only the dashboard page and the AMS list.

---

## Where your entries are saved

In the browser, on this computer. Your entries are kept per address, so always open the dashboard the same way, preferably with **Start Admission Dashboard**.

* **Download a backup** regularly: **Seats & settings → Download backup**.
* **To move your entries** to another computer or browser, use **Restore from backup** there.

---

## Using it

**Overview**
* The seat board shows every seat in every department as a square: filled, yet to come, vacant or excess, coloured by quota.
* The department-wise table is like your Overall sheet: Mgt, NRI, Merit, Total, TFW, Seats, Vacancy (excluding TFW), Filled %, Completed, Yet to come, Excess and Waiting. It also shows the percentage of the 750 sanctioned seats.

**Departments.** Pick a department on the left.
* **Type the numbers** (admission completed / yet to come per quota) if you only keep counts.
* **Or add students by name.** Click a vacant seat or **+ Add student**. In the name box, start typing a name, application number or phone, and the AMS applicants drop down. If you click into the empty name box, you get that department's AMS applicants first.
* **Picking a student fills in** the application number, phone, KEAM rank and the AMS quota. Change the quota (e.g. Management → Merit) or department before saving if needed. The form tells you when your choice differs from the AMS.
* **Paste names** adds a list in one go: one per line, optionally "name, phone, application no".
* **Side lists:** Waiting list, Enquiries, Disqualified and Cancelled, as in your Excel.
* **Summary for each department:** Management side (Mgt + NRI) completed / yet to come / total / excess, Merit filled and vacancy. Any quota that is over its seats is flagged.

**AMS applicants.** Every applicant from the AMS, with search, sorting and filters:
* by programme
* by AMS status (Admitted, Offer Accepted, Submitted…)
* by AMS quota
* **Not in the register**
* **Quota differs from AMS**

Use **Allot** to put a student on a seat. **Bring in AMS admissions…** adds, in one step, everyone the AMS marks Admitted or Offer Accepted who isn't in the register yet, with their AMS department and quota. You can change any of them afterwards. **Refresh from AMS** reads the latest list.

The AMS is only read, never changed. When you move a student from Management to Merit here, the Students list shows "AMS: Management" next to them, so you know the AMS still needs updating.

**Students and Enquiries:** searchable lists with an Excel download.

**Reports**
* **Admission Master (Excel)**, in your workbook's layout: an Overall sheet, one sheet per department with numbered seats and the side lists, every saved allotment round, all students and all enquiries.
* **Printable report**: department-wise position and Management-side summary, with a signature line.
* **Save allotment round**: keep the numbers for Second / Third / Final allotment and compare them side by side.
* **Day report**, **KEAM rank by department** and **Fees received**.

**Seats & settings:** change seat numbers, the AMS programme code for each department, the page title, the college name and the sanctioned intake. Backup, restore and erase are also here.

---

## Keeping student data safe

* **Never commit student data to GitHub.** `Admission Master 2027.xlsx`, CSV exports and backups contain students' names and phone numbers. A `.gitignore` in this folder keeps those files from being committed by accident.
* **Consider asking for a new AMS key.** The key was shared in a chat, so you may want the AMS provider to issue a new one. Then run `python3 ams_helper.py --new-key`.
* **The `apps-script/` folder** is the earlier Google Sheets version and is no longer needed.
