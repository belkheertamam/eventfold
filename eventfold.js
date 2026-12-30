// One row is one observed HTTP attempt. Never discard rows, even exact repeats.
(() => {
  "use strict";

  const limits = Object.freeze({ bytes: 2 * 1024 * 1024, attempts: 10_000, errors: 20 });
  const timestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

  function parseTime(at) {
    if (typeof at !== "string") return NaN;
    const match = timestamp.exec(at);
    if (!match) return NaN;

    // A parser can roll February 30 into March. Check the local date before
    // applying the offset, which itself can move the instant to another day.
    const date = new Date(match[1] + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(match[1])) return NaN;
    return Date.parse(at);
  }

  function parseRow(text, line) {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      return { error: "Invalid JSON. Put one complete object on each line." };
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { error: "Expected an object with id, at and status." };
    }
    const { id, at, status } = value;
    if (typeof id !== "string" || !id.trim()) {
      return { error: "id must be a non-blank string." };
    }
    const timeMs = parseTime(at);
    if (!Number.isFinite(timeMs)) {
      return { error: "at must be a valid ISO timestamp with seconds and a zone, e.g. 2026-01-01T12:00:00Z." };
    }
    if (!Number.isInteger(status) || (status !== 0 && (status < 100 || status > 599))) {
      return { error: "status must be an integer from 100 to 599, or 0 for a timeout." };
    }
    return { id, at, timeMs, status, line };
  }

  function groupAttempts(rows) {
    // Insertion order now orders event IDs by their first observation too.
    rows.sort((a, b) => a.timeMs - b.timeMs || a.line - b.line);
    const byId = new Map();
    for (const { id, at, timeMs, status, line } of rows) {
      if (!byId.has(id)) {
        byId.set(id, { id, attempts: [], successes: 0, firstSuccessIndex: -1, afterSuccess: 0 });
      }
      const group = byId.get(id);
      const success = status >= 200 && status < 300;
      const afterSuccess = group.firstSuccessIndex !== -1;
      if (afterSuccess) group.afterSuccess++;
      if (success) {
        group.successes++;
        if (!afterSuccess) group.firstSuccessIndex = group.attempts.length;
      }
      group.attempts.push({ at, timeMs, status, line, success, afterSuccess });
    }

    const groups = Array.from(byId.values());
    const summary = {
      attempts: rows.length, events: groups.length, recovered: 0,
      multipleSuccesses: 0, afterSuccess: 0, unresolved: 0,
    };
    for (const group of groups) {
      // These flags can overlap. A retry may recover and a later retry succeed again.
      group.recovered = group.firstSuccessIndex > 0;
      group.multipleSuccesses = group.successes > 1;
      group.unresolved = group.successes === 0;
      if (group.recovered) summary.recovered++;
      if (group.multipleSuccesses) summary.multipleSuccesses++;
      if (group.unresolved) summary.unresolved++;
      summary.afterSuccess += group.afterSuccess;
    }
    return { groups, summary, errors: [] };
  }

  function invalid(errors) {
    // Partial data could turn a successful delivery into an apparent failure.
    return { groups: [], summary: null, errors };
  }

  function analyze(text) {
    if (typeof text !== "string") {
      return invalid([{ line: 1, message: "Expected JSON Lines text." }]);
    }
    if (text.length > limits.bytes || new TextEncoder().encode(text).length > limits.bytes) {
      return invalid([{ line: 1, message: "Input exceeds 2 MiB. Use a smaller time range." }]);
    }

    const rows = [];
    const errors = [];
    let line = 0;
    for (const raw of text.split(/\r\n?|\n/)) {
      line++;
      if (!raw.trim()) continue;
      if (rows.length + errors.length >= limits.attempts) {
        errors.push({ line, message: "Input exceeds 10,000 attempts. Use a smaller time range." });
        break;
      }
      const row = parseRow(raw.trim(), line);
      if (row.error) {
        errors.push({ line, message: row.error });
        if (errors.length === limits.errors) break;
      } else {
        rows.push(row);
      }
    }
    if (errors.length) return invalid(errors);
    if (!rows.length) return invalid([{ line: 1, message: "Add at least one attempt." }]);
    return groupAttempts(rows);
  }

  const api = { analyze, limits };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.Eventfold = api;
})();
