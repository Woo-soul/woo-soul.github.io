"use strict";

function parseChannels(text, n) {
  const numbers = new Set();
  for (const token of text.split(",")) {
    const match = token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) return [];
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > n) return [];
    for (let i = start; i <= end; i++) numbers.add(i);
  }
  return [...numbers].sort((a,b) => a-b);
}

function standardize(values) {
  if (!values.length) return [];
  const mean = values.reduce((sum,x) => sum + x, 0) / values.length;
  const sd = Math.sqrt(values.reduce((sum,x) => sum + (x-mean)**2, 0) / values.length);
  return values.map(x => sd ? (x-mean)/sd : null);
}

function createCorrelation(state, resizePlots, download, sanitizeFilename) {
  const $ = id => document.getElementById(id);
  const enabled = $("corrEnabled");
  const panel = $("corrPanel");
  const source = $("corrSource");
  const period = $("corrPeriod");
  const mode = $("corrMode");
  const rows = $("corrRows");
  const status = $("corrStatus");
  const box = $("pairPlot");
  let worker, timer, pair, plot, snapshot;
  let version = 0;
  let busy = false;
  let seconds = 10;

  function closePair() {
    rows.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    plot?.destroy();
    plot = pair = null;
    $("pairView").hidden = true;
  }

  function resize() {
    if (plot) plot.setSize({ width: box.clientWidth, height: 190 });
  }

  function drawPair() {
    if (!pair) return;
    $("pairView").hidden = false;
    $("pairTitle").textContent = "CH" + pair.a + " vs CH" + pair.b;
    if (!window.uPlot) {
      box.textContent = "uPlot unavailable";
      return;
    }
    const now = state.paused && state.latest ? state.latest.tSec : performance.now()/1000;
    const visible = state.samples.filter(s => s.tSec >= now - state.windowSeconds);
    const key = source.value === "mag" ? "mags" : "phases";
    const data = [visible.map(s => s.tSec - now)];
    for (const ch of [pair.a, pair.b]) {
      const values = visible.map(s => s[key][ch-1]);
      data.push($("pairNorm").checked ? standardize(values) : values);
    }
    if (!plot) {
      plot = new uPlot({
        width: box.clientWidth, height: 190, scales: { x: { time: false } },
        series: [{ label: "s" }, { label: "CH"+pair.a, stroke: "#0f6b57", width: 3 },
          { label: "CH"+pair.b, stroke: "#b45309", width: 2, dash: [6,4] }]
      }, data, box);
    } else plot.setData(data);
    plot.setScale("x", { min: -state.windowSeconds, max: 0 });
  }

  function clearResults(message) {
    snapshot = null;
    rows.replaceChildren();
    $("corrExport").disabled = true;
    status.textContent = message;
  }

  function render(result) {
    snapshot = { ...result, timestamp: Date.now() };
    const { count, matches, flat } = result;
    status.textContent = count < 3 ? count + " / 3 samples required" :
      count + " samples · " + matches + (matches === 1 ? " matching pair" : " matching pairs") +
      (flat.length ? " · Constant: CH" + flat.join(", CH") : "");
    $("corrExport").disabled = !result.rows.length;
    const fragment = document.createDocumentFragment();
    result.rows.forEach(({a,b,r}, i) => {
      const button = document.createElement("button");
      button.className = "pair-row " + (r < 0 ? "negative" : "positive");
      button.dataset.index = i;
      button.setAttribute("aria-pressed", String(pair?.a === a && pair?.b === b));
      for (const value of [i+1, "CH"+a+" · CH"+b, (r > 0 ? "+" : "") + r.toFixed(4)]) {
        const span = document.createElement("span");
        span.textContent = value;
        button.append(span);
      }
      fragment.append(button);
    });
    rows.replaceChildren(fragment);
    drawPair();
  }

  function refresh() {
    if (!worker || busy) return;
    const n = state.channelCount;
    let channels = mode.value === "selected" ? parseChannels($("corrChannels").value,n)
      : Array.from({ length: n }, (_,i) => i+1);
    if ($("corrVisible").checked) {
      const plot = source.value === "mag" ? state.magnitudePlot : state.phasePlot;
      channels = channels.filter(i => plot?.series[i]?.show &&
        (source.value !== "mag" || !state.excludedMagnitude?.has(i)));
      if (mode.value === "ref" && !channels.includes(Number($("corrRef").value))) {
        return clearResults("Show the reference channel in Time-Series.");
      }
    }
    if (channels.length < 2) return clearResults("Choose at least two channels within 1–" + n + ".");
    const ref = mode.value === "ref" ? Number($("corrRef").value) : null;
    const now = state.paused && state.latest ? state.latest.tSec : performance.now()/1000;
    busy = true;
    worker.postMessage({ version, n, now, channels, ref, seconds, source: source.value,
      total: period.value === "total", sign: $("corrSign").value,
      min: Number($("corrMin").value), limit: Number($("corrLimit").value) });
  }

  function configure() {
    version++;
    clearInterval(timer);
    $("corrRef").max = state.channelCount || 1;
    for (const input of panel.querySelectorAll('input[type="number"]')) {
      if (!input.validity.valid || !input.value) input.value = input.defaultValue;
    }
    seconds = Number($("corrWindow").value);
    $("corrWindow").disabled = period.value === "total";
    $("corrRef").parentElement.hidden = mode.value !== "ref";
    $("corrChannels").parentElement.hidden = mode.value !== "selected";
    clearResults(worker ? "Waiting for samples…" : "Set at least two channels.");
    if (!worker) return;
    refresh();
    timer = setInterval(refresh, Number($("corrInterval").value)*1000);
  }

  function reset() {
    worker?.terminate();
    worker = null;
    busy = false;
    closePair();
    panel.hidden = !enabled.checked;
    $("workspace").classList.toggle("with-corr", enabled.checked);
    source.disabled = state.outputMode !== "both";
    if (source.disabled) source.value = state.outputMode;
    if (enabled.checked && state.channelCount >= 2) {
      try {
        worker = new Worker("./correlation-worker.js");
      } catch {
        clearInterval(timer);
        return clearResults("Worker unavailable. Use localhost or HTTPS.");
      }
      worker.onmessage = ({data}) => {
        busy = false;
        if (data.version === version) render(data);
        else refresh();
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = null;
        clearInterval(timer);
        clearResults("Analysis unavailable. Check worker loading and reset.");
      };
    }
    configure();
  }

  enabled.addEventListener("change", () => { reset(); resizePlots(); });
  $("corrReset").addEventListener("click", reset);
  panel.querySelector(".corr-settings").addEventListener("change", () => { closePair(); configure(); });
  $("pairClose").addEventListener("click", closePair);
  $("pairNorm").addEventListener("change", drawPair);
  rows.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !snapshot) return;
    closePair();
    pair = snapshot.rows[button.dataset.index];
    drawPair();
    for (const child of rows.children) child.setAttribute("aria-pressed", String(child === button));
  });
  $("corrExport").addEventListener("click", () => {
    if (!snapshot) return;
    const lines = ["timestamp_ms,source,period,window_s,samples,channel_a,channel_b,pearson_r"];
    for (const {a,b,r} of snapshot.rows) {
      lines.push([snapshot.timestamp,source.value,period.value,period.value === "recent" ? seconds : "",
        snapshot.count,a,b,r].join(","));
    }
    const name = sanitizeFilename($("corrFilename").value.replace(/(?:\.csv)+\s*$/i, ""));
    const filename = (name || "correlation-" + snapshot.timestamp) + ".csv";
    download(new Blob([lines.join("\n")+"\n"], { type: "text/csv;charset=utf-8" }), filename);
  });
  function visibilityChanged(kind) {
    if (!worker || !$("corrVisible").checked || source.value !== kind) return;
    closePair();
    configure();
  }

  return { reset, resize, visibilityChanged, add(sample) {
    if (!worker) return;
    worker.postMessage({ seconds, sample: { t: sample.tSec,
      mag: state.outputMode === "phase" ? null : sample.mags,
      phase: state.outputMode === "mag" ? null : sample.phases } });
  }};
}
