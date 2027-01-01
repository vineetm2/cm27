const IST = 330 * 60_000; // India has no daylight saving
const MIN = 60_000;
const DAY = 1440 * MIN;

// The moment `sla.minutes` of staffed time have passed since `from` (epoch ms).
export function responseDue(from, sla) {
  let left = sla.minutes * MIN;
  let t = from + IST;
  for (;;) {
    const midnight = Math.floor(t / DAY) * DAY;
    if (sla.days.includes(new Date(midnight).getUTCDay())) {
      const start = Math.max(t, midnight + sla.openMin * MIN);
      const close = midnight + sla.closeMin * MIN;
      if (start < close) {
        if (start + left <= close) return start + left - IST;
        left -= close - start;
      }
    }
    t = midnight + DAY;
  }
}

export const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
export const istTime = (ms) => new Date(ms + IST).toISOString().slice(0, 16).replace('T', ' ');
export const istHour = (ms) => new Date(ms + IST).toISOString().slice(0, 13);
