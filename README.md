# cm27: College Mantra lead intake

Captures an admission enquiry with consent, scores it, saves it to CMMID, drafts the WhatsApp reply for a counsellor to approve, and alerts when nobody responds within 15 staffed minutes.

**This repository is public.** Never commit `.env`, the database, or any student or parent data.

## Run

Needs Node 22.13 or later. There are no packages to install.

```
cp .env.example .env    # fill in STAFF_USERS and PRIVACY_CONTACT
npm start
npm test
```

- `/` is the enquiry form. Add `?utm_source=Instagram` to record the lead source.
- `/board` is the staff lead board.

To put it on a server, see [deploy/README.md](deploy/README.md).

## How a lead moves

1. The form needs consent. Students under 18 are asked to have a parent fill it in. The consent time, wording and version are stored with the lead.
2. The lead is saved locally first, then sent to CMMID. Failed syncs retry and cannot create duplicates.
3. A counsellor edits and approves the drafted reply, opens it in WhatsApp, sends it themselves, then clicks **I sent it**. Nothing is ever sent automatically.
4. The timer runs only in staffed hours. Overdue leads turn red on the board and post to `ALERT_WEBHOOK_URL`, without names or numbers.
5. **They opted out** blocks every lead on that number. There is no undo, and a later enquiry from the number stays blocked.

The logic is rules, not a language model, so no personal data goes to an AI provider.

## Score

Weights come from the 2027 playbook: intent 25, details 20, budget 20, decision maker 15, timeline 10, responsiveness 10. The points inside each weight, in `src/intake.js`, are starting assumptions. The score sets call order. It is not an admission probability.

## CMMID

Set the four `CMMID_` variables, using a dedicated staff account and the publishable key. Never use the service-role key. The agent writes to `students`, `parents`, `tasks` and `activities`. It moves a lead from `new` to `contacted`, and never overwrites a status a counsellor has set.

## Backups

With `BACKUP_DIR` set, the app copies its database once an hour, at startup and then within about a minute of each new hour (India time). It keeps the newest 24 copies, plus the last copy of each of the 14 most recent days that have one: at most 37 files. Files are named `intake-YYYY-MM-DDTHH.db`.

**A backup on the same disk as the database does not survive losing that disk.** The setup in `deploy/` keeps both on one disk, so there hourly copies cover mistakes and corruption only. [deploy/README.md](deploy/README.md#backups) covers this and how to restore.

## Before real leads

- Deploy with `deploy/`, which sets up HTTPS, a persistent disk and hourly backups. Elsewhere, pass the original `Host` header, set `TRUST_PROXY=1`, and run one instance.
- Have counsel review the consent wording and set a retention period. Nothing is deleted automatically yet.
- STOP replies arrive in WhatsApp, so a counsellor must record them on the board.
