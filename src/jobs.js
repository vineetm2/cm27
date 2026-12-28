const KINDS = ['create', 'contacted', 'opted_out'];

export async function syncOnce(store, cmmid, log = console.error) {
  if (!cmmid) return;
  for (const job of store.dueJobs()) {
    try {
      if (!KINDS.includes(job.kind)) throw new Error(`Unknown job ${job.kind}`);
      await cmmid[job.kind](store.get(job.lead_id));
      store.jobDone(job.id);
    } catch (e) {
      store.jobFailed(job, e.message);
      log(`Sync ${job.kind} for lead ${job.lead_id}: ${e.message}`);
    }
  }
}

export async function alertOnce(store, config, fetchFn = fetch, log = console.error) {
  for (const row of store.dueForAlert()) {
    // No name or phone: this text leaves our systems.
    const text = `Lead ${row.id.slice(0, 8)} (priority ${row.score}/100) has had no first response within ${config.sla.minutes} staffed minutes. ${config.baseUrl}/board#${row.id}`;
    log(text);
    if (config.alertWebhook) {
      try {
        const res = await fetchFn(config.alertWebhook, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        log(`Alert webhook failed, will retry: ${e.message}`);
        continue;
      }
    }
    store.markAlerted(row.id);
  }
}

// Runs `fn` repeatedly and never overlaps itself.
export function every(ms, fn) {
  let timer;
  let stopped = false;
  const tick = async () => {
    try { await fn(); } catch (e) { console.error(e.message); }
    if (!stopped) timer = setTimeout(tick, ms);
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}
