"use strict";

const sample = [
  ["order_817",   "09:00:00", 503],
  ["invoice_342", "09:00:01", 200],
  ["sync_508",    "09:00:02", 0],
  ["order_817",   "09:00:03", 429],
  ["invoice_342", "09:00:06", 204],
  ["sync_508",    "09:00:07", 502],
  ["order_817",   "09:00:12", 200],
  ["refund_103",  "09:00:14", 204],
  ["ticket_292",  "09:00:31", 500],
  ["ticket_292",  "09:00:33", 202],
  ["export_438",  "09:01:00", 201],
  ["export_438",  "09:01:15", 0],
].map(([id, time, status]) =>
  JSON.stringify({ id, at: "2026-05-12T" + time + "Z", status })
).join("\n");

const byId = id => document.getElementById(id);
const dialog = byId("input");
const log = byId("log");
const file = byId("file");
const search = byId("search");
const pageSize = 25;
const filters = {
  all: "All events", unresolved: "No 2xx", recovered: "Recovered",
  multipleSuccesses: "Multiple 2xx", afterSuccess: "After 2xx",
};
let groups = [], current = "", page = 0, filter = "all";

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function badge(attempt) {
  const tone = attempt.success ? "ok" : attempt.status >= 500 ? "bad" : "warn";
  return node("code", tone, attempt.status || "Timeout");
}

function sequence(attempts) {
  const path = node("span", "sequence");
  const visible = attempts.length <= 4 ? attempts : [attempts[0], null, attempts.at(-1)];
  for (const item of visible) {
    const step = node("span");
    step.append(item ? badge(item) : node("code", "", "+" + (attempts.length - 2)));
    path.append(step);
  }
  return path;
}

function outcome(group) {
  if (group.unresolved) return "No 2xx";
  if (group.multipleSuccesses) return "Multiple 2xx";
  if (group.afterSuccess) return "After 2xx";
  return group.recovered ? "Recovered" : "Acknowledged";
}

function elapsed(ms) {
  if (ms < 1000) return ms + " ms";
  if (ms < 60000) return (ms / 1000) + " s";
  return Math.floor(ms / 60000) + "m " + Math.floor(ms / 1000 % 60) + "s";
}

function timeline(group) {
  const trace = node("div", "trace");
  trace.tabIndex = 0;
  trace.setAttribute("role", "region");
  trace.setAttribute("aria-label", "Attempt history in UTC");
  const total = group.attempts.length;
  const intro = total + (total === 1 ? " attempt" : " attempts") + " · " +
    group.successes + " acknowledged · " + group.afterSuccess + " after the first 2xx";
  trace.append(node("p", "", intro));
  for (const attempt of group.attempts) {
    const row = node("div");
    const stamp = new Date(attempt.timeMs).toISOString();
    const time = node("time", "", stamp.replace("T", " "));
    time.dateTime = stamp;
    row.append(time, badge(attempt), node("small", "", "Line " + attempt.line));
    if (attempt.afterSuccess) row.append("After first 2xx");
    trace.append(row);
  }
  return trace;
}

function eventRow(group) {
  const details = node("details");
  const title = node("summary", "row");
  const span = group.attempts.at(-1).timeMs - group.attempts[0].timeMs;
  title.append(
    node("bdi", "", group.id), sequence(group.attempts),
    node("span", "outcome", outcome(group)),
    node("span", "time", group.attempts.length === 1 ? "—" : elapsed(span)),
  );
  details.append(title);
  details.addEventListener("toggle", () => {
    if (details.open && details.childElementCount === 1) details.append(timeline(group));
  });
  return details;
}

function matches(group, key) {
  return key === "all" || Boolean(group[key]);
}

function render() {
  const q = search.value.toLowerCase();
  const found = groups.filter(group => matches(group, filter) && group.id.toLowerCase().includes(q));
  const start = page * pageSize;
  const rows = found.slice(start, start + pageSize);
  const events = byId("events");
  events.replaceChildren(...rows.map(eventRow));
  if (!rows.length) events.append(node("p", "empty", "No matching events. Change the filter or search."));
  byId("count").textContent = rows.length ?
    (start + 1) + "–" + (start + rows.length) + " of " + found.length +
    (found.length === 1 ? " event" : " events") : "0 events";
  byId("prev").disabled = !page;
  byId("next").disabled = start + rows.length >= found.length;
  byId("prev").parentElement.hidden = found.length <= pageSize;
  for (const button of byId("filters").children) {
    button.setAttribute("aria-pressed", String(button.value === filter));
  }
}

function firstPage() {
  page = 0;
  render();
}

function showError(messages) {
  const box = byId("errors");
  box.replaceChildren(...messages.map(text => node("div", "", text)));
  box.focus();
}

function inspect(text) {
  const result = Eventfold.analyze(text);
  if (result.errors.length) {
    showError(result.errors.map(e => "Line " + e.line + " · " + e.message));
    return;
  }
  current = text;
  groups = result.groups;
  filter = "all";
  search.value = "";
  const example = text === sample;
  byId("restore").hidden = example;
  byId("edit").textContent = example ? "Open JSONL" : "Edit input";
  const summary = result.summary;
  byId("context").textContent = (example ? "Sample log" : "Local log") +
    " · " + summary.attempts + (summary.attempts === 1 ? " attempt" : " attempts") +
    " · " + summary.afterSuccess + " after the first 2xx";
  const buttons = byId("filters");
  buttons.replaceChildren();
  for (const [key, label] of Object.entries(filters)) {
    const button = node("button", "", label);
    button.value = key;
    button.append(node("span", "", groups.filter(g => matches(g, key)).length));
    button.onclick = () => { filter = key; firstPage(); };
    buttons.append(button);
  }
  firstPage();
  if (dialog.open) dialog.close();
}

search.oninput = firstPage;
function flip(delta) {
  page += delta;
  render();
  byId("filters").scrollIntoView({ block: "nearest" });
}
byId("next").onclick = () => flip(1);
byId("prev").onclick = () => flip(-1);
byId("edit").onclick = () => {
  log.value = current === sample ? "" : current;
  dialog.showModal();
  log.focus();
};
byId("cancel").onclick = () => dialog.close();
byId("run").onclick = () => inspect(log.value);
byId("restore").onclick = () => inspect(sample);
byId("example").onclick = () => {
  log.value = sample;
  log.dispatchEvent(new Event("input"));
  log.focus();
};
function clearErrors() {
  byId("errors").replaceChildren();
  file.value = "";
  byId("run").disabled = false;
}
log.oninput = clearErrors;
dialog.onclose = () => {
  log.value = "";
  clearErrors();
};
file.onchange = async () => {
  const selected = file.files[0];
  if (!selected) return clearErrors();
  // Keep the previous draft if the replacement fails, but never analyze it by mistake.
  byId("run").disabled = true;
  byId("errors").replaceChildren();
  if (selected.size > Eventfold.limits.bytes) {
    showError(["File exceeds 2 MiB. Draft unchanged. Choose a smaller file or edit the text."]);
    return;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer());
    if (selected !== file.files[0]) return;
    log.value = text;
    clearErrors();
  } catch {
    if (selected === file.files[0]) {
      showError(["Cannot read the file. Draft unchanged. Choose a UTF-8 file or edit the text."]);
    }
  }
};
inspect(sample);
