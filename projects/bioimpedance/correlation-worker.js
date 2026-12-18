"use strict";

// Online centered cross-products keep cumulative memory independent of duration.
class Moments {
  constructor(n) {
    this.count = 0;
    this.mean = new Float64Array(n);
    this.delta = new Float64Array(n);
    this.cross = new Float64Array(n * n);
  }

  add(values) {
    const n = values.length;
    const count = ++this.count;
    for (let i = 0; i < n; i++) {
      this.delta[i] = values[i] - this.mean[i];
      this.mean[i] += this.delta[i] / count;
    }
    for (let i = 0; i < n; i++) {
      const scale = this.delta[i] * ((count - 1) / count);
      for (let j = i; j < n; j++) this.cross[i * n + j] += scale * this.delta[j];
    }
  }

  rank({ channels, ref, sign, min, limit }) {
    const n = this.mean.length;
    const pairs = [];
    const sd = this.mean.map((_, i) => Math.sqrt(this.cross[i * n + i]));
    const flat = channels.filter(i => sd[i - 1] === 0);
    for (const a of channels) {
      if (ref && a !== ref) continue;
      for (const b of channels) {
        if (ref ? a === b : b <= a) continue;
        const i = Math.min(a,b) - 1;
        const j = Math.max(a,b) - 1;
        const raw = this.cross[i * n + j] / (sd[i] * sd[j]);
        if (!Number.isFinite(raw)) continue;
        const r = Math.max(-1, Math.min(1, raw));
        if (Math.abs(r) < min || (sign === "positive" && r <= 0) || (sign === "negative" && r >= 0)) continue;
        pairs.push({ a, b, r });
      }
    }
    pairs.sort((x,y) => Math.abs(y.r) - Math.abs(x.r));
    return { flat, matches: pairs.length, rows: pairs.slice(0, limit) };
  }
}

const totals = {};
let historyRows = [];
let head = 0;

function prune(cutoff) {
  while (head < historyRows.length && historyRows[head].t < cutoff) historyRows[head++] = null;
  if (head > 512 && head * 2 > historyRows.length) {
    historyRows = historyRows.slice(head);
    head = 0;
  }
}

self.onmessage = ({ data }) => {
  if (data.sample) {
    const sample = data.sample;
    for (const key of ["mag", "phase"]) {
      if (!sample[key]) continue;
      totals[key] ??= new Moments(sample[key].length);
      totals[key].add(sample[key]);
    }
    historyRows.push(sample);
    prune(sample.t - data.seconds);
    return;
  }

  const { source, total, now, seconds, n, version } = data;
  prune(now - seconds);
  let stats = totals[source];
  if (!total) {
    stats = new Moments(n);
    for (let k = head; k < historyRows.length; k++) stats.add(historyRows[k][source]);
  }
  const count = stats?.count || 0;
  const result = count >= 3 ? stats.rank(data) : { rows: [], matches: 0, flat: [] };
  self.postMessage({ version, count, ...result });
};
