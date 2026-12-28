import { loadConfig } from './config.js';
import { Store } from './store.js';
import { Cmmid } from './cmmid.js';
import { createServer } from './server.js';
import { alertOnce, every, syncOnce } from './jobs.js';

let config;
try {
  config = loadConfig();
} catch (e) {
  console.error(`Configuration problem:\n${e.message}`);
  process.exit(1);
}
const store = new Store(config.dbPath, config.sla);
const cmmid = config.cmmid && new Cmmid(config.cmmid);
if (!cmmid) console.warn('CMMID sync is off. Leads queue locally until it is configured.');

const stops = [every(5_000, () => syncOnce(store, cmmid)), every(15_000, () => alertOnce(store, config))];
if (config.backupDir) stops.push(every(600_000, () => store.backup(config.backupDir)));
const server = createServer({ store, config });
server.listen(config.port, () => console.log(`Form: ${config.baseUrl}/  Board: ${config.baseUrl}/board`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stops.forEach((stop) => stop());
    server.close(() => process.exit(0));
    server.closeIdleConnections();
  });
}
