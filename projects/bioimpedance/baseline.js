"use strict";

// Merge the closest adjacent clusters first, bounding the total spread (complete linkage).
function baselineGroups(values, spread, interval = false) {
  const sorted = values.map((v, i) => ({ v, ch: i + 1 })).sort((a,b) => a.v - b.v);
  const groups = [];
  for (const { v, ch } of sorted) {
    const bin = interval ? Math.floor(v / spread) : v;
    const last = groups.at(-1);
    if (last && last.bin === bin) last.ids.push(ch);
    else groups.push({ bin, lo: interval ? bin * spread : v,
      hi: interval ? (bin + 1) * spread : v, ids: [ch] });
  }
  if (interval) return groups;
  while (groups.length > 1) {
    let best = -1;
    let width = Infinity;
    for (let i = 0; i < groups.length - 1; i++) {
      const gap = groups[i+1].hi - groups[i].lo;
      if (gap <= spread && gap < width) {
        width = gap;
        best = i;
      }
    }
    if (best < 0) break;
    const [right] = groups.splice(best+1, 1);
    groups[best].hi = right.hi;
    groups[best].ids.push(...right.ids);
  }
  return groups;
}

function createBaseline(state, redraw, visibilityChanged) {
  const el = name => document.getElementById("base"+name);
  const display = el("Display"), mode = el("Mode"), capture = el("Capture");
  const status = el("Status"), hint = el("Hint"), ref = el("Ref");
  const format = v => Number(v.toFixed(3)).toString();
  let values = null, pending = null, floor = 0.1, view = "raw";
  let buttons = [];
  const storageKey = "bioimpedance.customRanges.v1";
  let ranges = [];
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) ranges = saved.filter(r =>
      Number.isFinite(r?.low) && Number.isFinite(r.high) && r.low <= r.high);
  } catch { /* Storage may be disabled. Keep groups in memory. */ }

  const activeRanges = new Set();
  const membersOf = ({ low, high }) => values.flatMap((v,i) => v >= low && v <= high ? [i+1] : []);

  function saveRanges() {
    build();
    try {
      localStorage.setItem(storageKey, JSON.stringify(ranges));
    } catch {
      hint.textContent = "Browser storage unavailable. Changes apply to this tab only.";
    }
  }

  function toggleRange(range) {
    const ids = membersOf(range);
    const current = selected();
    if (!el("Multi").checked || (!activeRanges.size && current.size === values.length)) {
      activeRanges.clear();
      current.clear();
    }
    if (activeRanges.delete(range)) {
      // Keep channels shared with other selected ranges.
      const keep = new Set([...activeRanges].flatMap(membersOf));
      ids.forEach(id => { if (!keep.has(id)) current.delete(id); });
    } else {
      activeRanges.add(range);
      ids.forEach(id => current.add(id));
    }
    apply(current);
    updateSelection();
  }
  const queued = new Set();
  const lastVisibility = {};
  const excluded = state.excludedMagnitude = new Set();

  function controls() {
    const available = state.outputMode !== "phase";
    document.getElementById("baseline").hidden = !available;
    const ready = available && state.connected && !state.paused && !!state.channelCount;
    if (pending && !ready) cancel("Capture interrupted");
    capture.disabled = !ready;
    if (!values && !pending) {
      const next = !state.connected ? "Connect to capture" :
        state.paused ? "Resume to capture" : "Capture at rest";
      if (status.textContent !== next && (next !== "Capture at rest" || !status.textContent ||
          ["Connect to capture","Resume to capture"].includes(status.textContent))) status.textContent = next;
    }
  }

  function cancel(message) {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    capture.textContent = "Capture baseline";
    el("Duration").disabled = false;
    status.textContent = message;
  }

  function reset() {
    activeRanges.clear();
    const hadValues = !!values;
    cancel("");
    values = null;
    buttons = [];
    el("Options").hidden = true;
    el("Reset").disabled = display.disabled = true;
    display.value = "raw";
    changeView();
    if (hadValues && state.magnitudePlot) selectAll();
    controls();
  }

  function finish() {
    const { mean, count, duration } = pending;
    if (!count) return cancel(values ? "No frames · previous baseline retained" : "No valid frames received");
    values = mean;
    activeRanges.clear();
    cancel(count + " frames · " + duration + " s · fixed");
    el("Options").hidden = display.disabled = el("Reset").disabled = false;
    const previous = ref.value;
    ref.replaceChildren(...values.map((v,i) => new Option("CH"+(i+1)+" · "+format(v)+" Ω", i+1)));
    if (Number(previous) <= values.length && previous) ref.value = previous;
    changeView();
    build();
  }

  capture.onclick = () => {
    if (pending) return cancel(values ? "Previous baseline retained" : "Capture cancelled");
    if (!el("Duration").reportValidity()) return;
    const duration = el("Duration").valueAsNumber;
    const end = performance.now() + duration * 1000;
    pending = { duration, end, count: 0, mean: Array(state.channelCount).fill(0),
      timer: setTimeout(finish, duration * 1000) };
    el("Duration").disabled = true;
    capture.textContent = "Cancel capture";
    status.textContent = "Hold still · " + duration + " s";
  };

  function add(sample) {
    if (!pending) return;
    if (sample.tSec * 1000 >= pending.end) return finish();
    const count = ++pending.count;
    for (let i = 0; i < pending.mean.length; i++) {
      pending.mean[i] += (sample.mags[i] - pending.mean[i]) / count;
    }
    status.textContent = "Capturing · " + ((pending.end - sample.tSec*1000)/1000).toFixed(1) + " s left";
  }

  function convert(raw, i) {
    if (view === "raw") return raw;
    const delta = raw - values[i];
    if (view === "delta") return delta;
    return excluded.has(i+1) ? null : 100 * delta / values[i];
  }

  function changeView() {
    view = display.value;
    el("Floor").parentElement.hidden = view !== "percent";
    excluded.clear();
    if (view === "percent") {
      if (!el("Floor").checkValidity()) el("Floor").value = floor;
      floor = el("Floor").valueAsNumber;
      values.forEach((v,i) => { if (v < floor) excluded.add(i+1); });
    }
    const label = { raw: "Magnitude", delta: "ΔZ (Ω)", percent: "ΔZ / Z₀ (%)" }[view];
    document.getElementById("magHeading").textContent = label;
    if (state.magnitudePlot) {
      state.magnitudePlot.axes[1].label = view === "raw" ? "magnitude" : label;
      state.magnitudePlot.redraw(true, true);
    }
    updateSelection();
    visibilityChanged("mag");
    redraw();
  }

  function selected() {
    const ids = new Set();
    state.magnitudePlot?.series.forEach((s,i) => { if (i && s.show) ids.add(i); });
    return ids;
  }

  function apply(ids) {
    const plot = state.magnitudePlot;
    if (!plot) return;
    plot.batch(() => {
      for (let i = 1; i < plot.series.length; i++) {
        if (plot.series[i].show !== ids.has(i)) plot.setSeries(i, { show: ids.has(i) });
      }
    });
    onVisibility("mag");
    redraw();
  }

  function selectAll() {
    activeRanges.clear();
    apply(new Set(state.magnitudePlot?.series.map((_,i) => i)));
    updateSelection();
  }

  function choose(ids) {
    activeRanges.clear();
    const current = selected();
    if (!el("Multi").checked || current.size === values.length) return apply(new Set(ids));
    const remove = ids.every(id => current.has(id));
    ids.forEach(id => remove ? current.delete(id) : current.add(id));
    apply(current);
  }

  function updateSelection() {
    if (!values) return;
    const ids = selected();
    const all = ids.size === values.length;
    for (const { button, members, range } of buttons) {
      if (range && !members.every(id => ids.has(id))) activeRanges.delete(range);
      const active = range ? activeRanges.has(range) :
        members ? !all && members.every(id => ids.has(id)) : all && !activeRanges.size;
      button.setAttribute("aria-pressed", String(active));
    }
    const visible = [...ids].filter(id => !excluded.has(id));
    const list = visible.map(id => "CH"+id+" ("+format(values[id-1])+" Ω)");
    const skipped = ids.size - visible.length;
    el("Selection").textContent = visible.length + " / " + values.length + " shown" +
      (skipped ? " · " + skipped + " below Min Z₀" : "") +
      (list.length ? "  ·  " + list.join("   ·   ") : "");
  }

  function onVisibility(kind) {
    if (queued.has(kind)) return;
    queued.add(kind);
    queueMicrotask(() => {
      queued.delete(kind);
      const mag = kind === "mag";
      const plot = mag ? state.magnitudePlot : state.phasePlot;
      if (!plot) return;
      const signature = plot.series.slice(1).map(s => s.show ? "1" : "0").join("");
      if (lastVisibility[kind] === signature) return;
      lastVisibility[kind] = signature;
      const count = plot.series.slice(1).filter(s => s.show).length;
      const check = document.getElementById(mag ? "magnitudeAllChannels" : "phaseAllChannels");
      check.checked = count === plot.series.length - 1;
      check.indeterminate = count > 0 && !check.checked;
      if (mag) updateSelection();
      visibilityChanged(kind);
    });
  }

  function makeButton(label, members, range = null) {
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = label;
    button.onclick = members ? () => choose(members) : selectAll;
    if (members) button.title = members.map(id => "CH"+id+" · "+format(values[id-1])+" Ω").join("\n");
    buttons.push({ button, members, range });
    if (!range) return el("Groups").append(button);
    button.disabled = !members.length;
    button.onclick = () => toggleRange(range);
    const chip = document.createElement("span");
    chip.className = "saved-range";
    const remove = document.createElement("button");
    remove.className = "secondary";
    remove.textContent = "×";
    remove.title = "Remove " + label;
    remove.setAttribute("aria-label", remove.title);
    remove.onclick = () => {
      activeRanges.delete(range);
      ranges = ranges.filter(r => r !== range);
      saveRanges();
    };
    chip.append(button, remove);
    el("Groups").append(chip);
  }

  const fields = { similar: ["Spread"], interval: ["Step"], range: ["Low","High"], ref: ["Ref","Tolerance"] };
  function build() {
    if (!values) return;
    const key = mode.value;
    if (key !== "range") activeRanges.clear();
    for (const name of Object.values(fields).flat()) {
      el(name).parentElement.hidden = !fields[key].includes(name);
    }
    const manual = key === "range" || key === "ref";
    el("Apply").hidden = !manual;
    el("Save").hidden = key !== "range";
    buttons = [];
    el("Groups").replaceChildren();
    makeButton("All · "+values.length, null);
    hint.textContent = manual ? "Apply to select matching channels." :
      key === "similar" ? "Closest baselines merge first, up to the maximum spread." :
      "Each interval includes its lower bound and excludes its upper bound.";
    if (key === "range") {
      hint.textContent = "Apply once or save a group in this browser. Click a saved range to show its channels.";
      ranges.forEach((range, i) => {
        const ids = membersOf(range);
        makeButton(`Group ${i+1} · ${range.low}–${range.high} Ω · ${ids.length} ch`, ids, range);
      });
    } else if (!manual) {
      const input = el(fields[key][0]);
      if (!input.checkValidity()) hint.textContent = "Enter a valid grouping width.";
      else for (const { lo,hi,ids } of baselineGroups(values, input.valueAsNumber, key === "interval")) {
        makeButton(format(lo) + (lo === hi ? "" : "–"+format(hi)) + " Ω · "+ids.length, ids);
      }
    }
    updateSelection();
  }

  el("Save").onclick = () => {
    if (!fields.range.every(name => el(name).reportValidity())) return;
    const low = el("Low").valueAsNumber, high = el("High").valueAsNumber;
    if (low > high) return hint.textContent = "From must not exceed To.";
    if (ranges.some(r => r.low === low && r.high === high)) return hint.textContent = "Range already saved.";
    ranges.push({ low, high });
    saveRanges();
    el("Groups").scrollTop = el("Groups").scrollHeight;
  };

  el("Apply").onclick = () => {
    if (!fields[mode.value].every(name => el(name).reportValidity())) return;
    const center = values[Number(ref.value)-1], tolerance = el("Tolerance").valueAsNumber;
    const byRef = mode.value === "ref";
    const low = byRef ? center-tolerance : el("Low").valueAsNumber;
    const high = byRef ? center+tolerance : el("High").valueAsNumber;
    const ids = membersOf({ low, high });
    if (low > high) hint.textContent = "From must not exceed To.";
    else if (!ids.length) hint.textContent = "No matches. Selection unchanged.";
    else {
      hint.textContent = format(low)+"–"+format(high)+" Ω · "+ids.length+" matched";
      choose(ids);
    }
  };
  for (const name of ["Mode","Spread","Step","Low","High","Ref","Tolerance"]) el(name).onchange = build;
  el("Reset").onclick = reset;
  display.onchange = el("Floor").onchange = changeView;
  return { add, controls, reset, onVisibility, convert };
}
