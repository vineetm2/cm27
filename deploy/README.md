# Deploy to a VPS

Runs the app behind Caddy, which handles HTTPS. Use Ubuntu 24.04 in a Mumbai region with 1 GB RAM or more.

## First time

1. Create the server with SSH-key login. In the provider's firewall allow ports 22, 80 and 443 only, and turn on daily snapshots.
2. Point a DNS A record, such as `apply.yourdomain.com`, at the server's IP address. Wait until it resolves, because the HTTPS certificate depends on it.
3. On the server:

```
sudo git clone https://github.com/vineetm2/cm27 /opt/cm27
cd /opt/cm27
sudo deploy/setup.sh apply.yourdomain.com privacy@yourdomain.com Asha,Ravi
```

It installs Docker, creates a board login per counsellor, prints the passwords once and starts everything. Settings live in `deploy/app.env`, which only root can read and git ignores.

4. Fill in the `CMMID_` lines in `deploy/app.env`, then apply them:

```
sudo docker compose -f deploy/compose.yaml up -d
```

5. Submit one test enquiry. Check that it appears on `/board` and in CMMID, then delete it from CMMID.
6. Add `https://<domain>/health` to a free uptime monitor.

## Day to day

Run these from `/opt/cm27`.

| Task | Command |
|---|---|
| Update | `sudo git pull --ff-only && sudo docker compose -f deploy/compose.yaml up -d --build --wait` |
| Logs | `sudo docker compose -f deploy/compose.yaml logs -f app` |
| Status | `sudo docker compose -f deploy/compose.yaml ps` |
| Add or remove a counsellor | Edit `STAFF_USERS` in `deploy/app.env`, then run `up -d` as in step 4 |

**Never run `docker compose down -v`.** The `-v` deletes every lead and backup.

## Backups

The app copies its database hourly to `/data/backups`. It keeps the newest 24 copies, plus the last copy of each of the 14 most recent days that have one.

**Those copies are on the same disk as the live data.** They cover mistakes and corruption, losing at most about an hour of leads. They do not survive a lost disk or server. Only the provider's snapshots cover that, so with daily snapshots a disk failure can still lose up to a day of leads.

To see the copies:

```
sudo docker compose -f deploy/compose.yaml exec app ls /data/backups
```

To restore one, give its hour in India time, such as `2026-12-28T14`. A date alone, such as `2026-12-28`, restores the last copy kept from that day.

```
sudo docker compose -f deploy/compose.yaml stop app
sudo docker compose -f deploy/compose.yaml run --rm app node src/restore.js YYYY-MM-DDTHH
sudo docker compose -f deploy/compose.yaml up -d
```

The current database is moved to a `replaced-…` folder in `/data`, not deleted. Remove that folder once you are sure, because it holds personal data. Opt-outs recorded after the backup are lost on restore, so re-enter them.
