# GREYS Staff Portal — How it works

**Live:** https://staff.greyscheese.com  ·  **Manager console:** https://staff.greyscheese.com/manager.html (password `grey709`)

Three static pages, no app server (nothing to cold-start):

- **`index.html`** — the staff portal. View-only: notes & specials tiles, events, calendar, Memphis reservations, music. A "🔐 Manager" link opens the console. The **Schedule** tile opens `schedule.html` (the old Schedule and Request Off tiles were removed — schedule info lives on the calendar, and time-off requests live on the Schedule page).
- **`manager.html`** — the manager console. Password login, left sidebar menu, then clean record lists for Content / Schedules / Employees: readable rows with type & location badges, location filter chips (All / Memphis / Nashville / Franklin), and a proper edit window per item (each item carries its own location). Plus time-off approvals and the **Staff Scheduling** tab (all three weekly grids + print). CSV import lives under each list.
- **`schedule.html`** — the schedule view. The full weekly grid for the location is **public — no login needed**. An inline "See your own shifts" card lets staff type their **employee ID** (any text the manager put on their record — no password; internal tool) to unlock their own week (shifts, roles, hours, row highlighted in the grid) and a **Request time off** form (name auto-filled from their record) with their request history and statuses; approved time off shows as OFF badges.

## Staff scheduling

- **Roster:** Manager console → Staff → Employees (the same tab has time card fixes, time-off requests and shift swaps; Staff Scheduling is just the weekly grids; notes, specials and announcements have their own "Notes & Announcements" section). Name, employee ID (the staff login — any text: number, initials, nickname; unique per location, matched case-insensitively), role, active/inactive. Per location. CSV import supported (`name, employee_id, role, active`).
- **Weekly grids:** the Staff Scheduling tab shows all three locations at once (shared week navigation), each with its own **🖨 Print** (opens a printer-friendly landscape sheet) and **⧉ Copy previous week** buttons. Click any cell to add a shift (start, end, role, note); click a shift chip to edit or delete. The editor's **Copy this shift to…** row duplicates it to any employee/day of the week. Week starts Monday.
- **Locations:** the console has no global location switch — each item carries its own location (filter chips per list). The manager console is desktop-first; the staff pages are phone-first.
- **Staff see only the posted schedule (2026-12-30):** the grids edit `portal_shifts`, the managers' working copy. **📣 Publish & notify** saves a snapshot in `portal_publishes`, and everything staff see (schedule.html, the portal home tile, day-before texts and emails, swap offers) reads the newest snapshot through the view `portal_posted_shifts`. An edit stays private until the week is published again; a week never published shows "isn't posted yet" and sends no reminders. Approving a swap updates that one shift on the posted week by itself. SQL: `supabase/sql/2026-12-30_posted_schedule_only_1_view.sql` (before the pages), `..._2_lock.sql` (after them; only signed-in managers can read `portal_shifts`). Test: `tests/test-posted-schedule.js`.
- **Shared staff pool:** Nashville and Franklin share employees (`LOC_GROUPS` in manager.html and schedule.html). Both manager grids show the combined roster; a shift belongs to the grid it's added on. Staff at either site see shifts from both, tagged NSH/FRK, and their time-off requests count across both sites. Memphis is separate.
- **Time off:** approved requests (Time Off tab) automatically show as red **OFF** badges on both the manager grid and schedule.html, matched by employee **name** (case-insensitive) — keep roster names identical to the names staff use on the request form. The shift editor warns if you schedule someone on an approved off day. Staff can also ask for **part of a day** (one date + Off from / Until → `start_time`/`end_time`); those show as **OFF 2p–5p**, and the editor warning names the hours.
- **Employee login:** schedule.html looks the typed ID up in `portal_employees.login_id` (active only) — no password, no signup. Remembered in the browser; "Not you?" switches user.

## Hosting

- Repo: **`github.com/brad695/staff-portal`** → Render **Static Site** `greys-staff-portal` (publish dir `.`, auto-deploys on commit). To update the live site, commit/upload the changed file to the repo.
- Custom domain `staff.greyscheese.com` is registered on `greys-staff-portal` (CNAME → `greys-staff-portal.onrender.com`).

## Data (Supabase, project `vdvtrevhqalmjwhjhjug`)

Pages read directly via the publishable key; all writes go through the **`portal-api` Edge Function** (password-checked server-side).

- **`portal_items`** — unified content. Columns: `type` (note/special/event), `title`, `body`, `date`, `time`, `end_date`, `repeat` (none/weekly/biweekly/monthly), `repeat_until`. Notes need only a title; specials/events need a date.
- **`portal_schedules`** — schedule entries (`name, date, end_date, note`).
- **`portal_time_off`** — staff time-off requests (public insert; approvals via the function).
- **`portal_employees`** — scheduling roster (`name, login_id, role, location, active`). `login_id` is the free-text employee ID, unique per location; used as the passwordless staff login on schedule.html.
- **`portal_shifts`** — individual shifts (`employee_id → portal_employees, date, start_time, end_time, role, note, location`). Deleting an employee cascades to their shifts. Function actions: `add/update/delete-employee`, `bulk-add-employees`, `add/update/delete-shift`, `bulk-add-shifts`, `copy-week`.

**Recurrence:** set `repeat` + `repeat_until` on a special or event and it expands automatically on the staff page and calendar (e.g. a weekly Tuesday special shows every Tuesday until the end date).

**CSV columns** — Content: `type, title, date, time, end_date, repeat, repeat_until, details`. Schedules: `name, date, end_date, note`. Dates `YYYY-MM-DD`, times `HH:MM` (24h) or blank.

## Reservations (Wix)

The Reservations/Resys tab and the calendar pull from Wix Table Reservations via the Edge Function, **filtered to the Memphis location only** (`WIX_LOCATION_ID`, default hard-coded to Memphis). On the calendar each reservation shows as its own tile (time · name · party size); cancelled/declined/no-shows are hidden.

## Edge Function secrets

Set in Supabase → Edge Functions → Secrets:

| Secret | Purpose |
|---|---|
| `NOTES_PASS` | manager password (currently `grey709`) |
| `WIX_API_KEY` | Wix API key |
| `WIX_SITE_ID` | Wix site ID |
| `WIX_LOCATION_ID` | (optional) Wix reservation location to show; defaults to Memphis |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID (starts `AC…`) |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token |
| `TWILIO_FROM` | the Twilio phone number in E.164 (`+1901…`), or a Messaging Service SID (`MG…`) |
| `PORTAL_CRON_KEY` | shared key that lets the pg_cron job call `remind-shifts` (and nothing else) — must match the key inside the cron job (`select command from cron.job where jobname='portal-shift-reminders';`) |

`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

## Texts (Twilio SMS)

Staff add their own mobile number on **schedule.html → Notifications** (stored in `portal_employee_contacts.phone`; clearing the field opts out). Managers can also set, change, or remove a number in the employee editor (Employees list → Edit → Mobile). With the three `TWILIO_*` secrets set, the Edge Function texts staff on top of the existing emails:

- **📣 Publish & notify** — everyone whose week changed gets a text with their shifts.
- **Announcements** — emailed *and* texted; the **Quick text (SMS only)** card on the same tab sends a one-off text (action `send-sms`) without posting anything to the staff page.
- **Time-off decisions** — approving/denying a request texts (and emails) the employee, matched by name like the OFF badges.
- **Shift swaps** — the coworker gets a text when offered a shift; both sides get one on approve/deny.
- **Shift reminders** — a `pg_cron` job (`portal-shift-reminders`, 21:30 UTC daily = 3:30/4:30pm Central) calls action `remind-shifts`, texting everyone who works **tomorrow** (Central time). One reminder per employee per day, deduped in `portal_sms_log` (which also logs every SMS sent, with errors). The cron job authenticates with `PORTAL_CRON_KEY`.

If Twilio secrets are missing, everything still works — texts are just skipped. **US compliance:** a regular local number needs A2P 10DLC registration (or use a verified toll-free number) before carriers reliably deliver; trial accounts can only text verified numbers.

## Wine order (spreadsheet of weekly sales → rep texts)

**Page:** `wine.html` (manager sign-in; Wine Order tile on the portal home, and the console's **Links** menu). **Function:** `wine-orders` (verify_jwt off; checks the sign-in itself). **Tables:** `wine_settings`, `wine_reps`, `wine_items`, `wine_daily_sales`, `wine_daily_days`, `wine_counts`, `wine_weeks`, `wine_runs` + `wine_run_lines` (sent orders), `wine_sms` (all service-role only). SQL: `supabase/sql/2026-12-16_wine_orders.sql`, `2026-12-17_wine_running_inventory.sql`, `2026-12-28_wine_weekly_sheet.sql`.

- **Sales are stored per day.** Every **Sunday 11am Central** (17:00 UTC) the `wine-orders-weekly` pg_cron job pulls the last two Sun–Sat weeks from Square (Wine / Wine GLS / Wine BTL, never Retail Wine; returns subtracted): glasses and bottles per wine, plus **wine flights** by colour. The page also pulls any missing days, and today, whenever it opens ("Pull sales" forces it). If Settings has a mobile number, the Sunday job texts a link.
- **The sheet:** one row per wine, one column per week (Sun–Sat, 4–12 weeks) showing bottles used (or glasses + bottles), then **Avg/wk** over the chosen date range (date pickers or Last week / 2 / 4 / 8 wks), **Count**, **On hand**, **Target**, **Order** (cases) and bottles.
- **Inventory:** every count is its own row in `wine_counts` (a fix within 30 minutes replaces the last one). **On hand** = last count + bottles in orders sent since − bottles used since (on the count's own day only sales after the count). Bottles used = bottles + glasses ÷ pours per bottle + the wine's flight share. **Target** = Avg/wk × the cushion (default +25%), or **min par** if higher. **Order** = whole cases to get from on hand back to target; type over it to change (kept on that device until sent). A never-counted wine orders the full target.
- **Flights:** the manager picks which wines poured each colour "from week of" a Sunday; picks carry forward until changed. Each flight (6 oz, set in Settings) is split evenly across them.
- **Rep text:** Settings → "Text to the wine reps" sets the message ({rep}, {company}, {shop}, {order}, {cases}, {sign}) and each wine line ({cases}, {wine}, {bottles}, {case_size}), with a live preview; blank = standard wording (`wine_settings.sms_template`, `sms_line`).
- **Review order** shows every text first. **Send** texts each distributor rep only their own wines (Twilio, same `TWILIO_*` secrets). **Mark ordered, no texts** is for orders placed another way. Either way it is saved as a sent order and its bottles go onto on hand. The **Orders** tab lists them, resends failed texts, and removes an order that never happened.
- **Wines:** new Square wines arrive off the sheet and switch on the first week they sell. Set each wine's rep, display name (what the rep sees), style, pours per bottle, min par, case size, cost. Turning a wine off keeps it off.
- **Reps:** name, company, mobile.

## Notes / follow-ups

- **Edit protection:** the manager password is verified inside the Edge Function, so it never ships in the page. Reads are open to anyone with the URL (internal staff tool).
- **Legacy files:** `server.js` and `notes.json` are the old Node app and are no longer used (the live site serves only `index.html` + `manager.html`). Left in place for reference.
- **Security advisory (tickets side, unrelated):** the `holds` table has Row Level Security **disabled** — anyone with the anon key can read/write it. To lock down: `ALTER TABLE public.holds ENABLE ROW LEVEL SECURITY;` plus policies.
