"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { analyze, limits } = require("../eventfold.js");

const at = "2024-02-29T12:00:00Z";
const row = (id, status, time = at) => JSON.stringify({ id, at: time, status });
const run = (...lines) => analyze(lines.join("\n"));

test("normalizes zones, sorts by instant, and breaks ties in input order", () => {
  const result = run(
    row("a", 204, "2024-02-29T15:00:00.001+03:00"),
    row("b", 503, "2024-02-29T06:59:59.9-05:00"),
    row("a", 0),
    row("a", 429, "2024-02-29T13:00:00.00+01:00"),
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.groups.map(g => g.id), ["b", "a"]);
  const [b, a] = result.groups;
  assert.equal(b.unresolved, true);
  assert.equal(b.firstSuccessIndex, -1);
  assert.equal(a.firstSuccessIndex, 2);
  assert.equal(a.recovered, true);
  assert.deepEqual(a.attempts.map(r => r.line), [3, 4, 1]);
  assert.deepEqual(a.attempts[2], {
    at: "2024-02-29T15:00:00.001+03:00", timeMs: Date.parse(at) + 1,
    status: 204, line: 1, success: true, afterSuccess: false,
  });
});

test("counts all attempts after first 2xx, including failures and identical rows", () => {
  const result = run(
    row("x", 500), row("x", 200), row("x", 200), row("x", 504),
    row("y", 299), row("y", 0), row("z", 300), row("z", 199),
  );
  assert.deepEqual(result.summary, {
    attempts: 8, events: 3, recovered: 1, multipleSuccesses: 1,
    afterSuccess: 3, unresolved: 1,
  });
  const [x, y] = result.groups;
  assert.deepEqual(x.attempts.map(r => r.afterSuccess), [false, false, true, true]);
  assert.equal(x.successes, 2);
  assert.equal(x.afterSuccess, 2);
  assert.equal(x.multipleSuccesses, true);
  assert.equal(x.recovered, true);
  assert.equal(y.recovered, false);
  assert.equal(y.unresolved, false);
});

test("preserves exact event IDs, including special object keys, and discards extra fields", () => {
  const ids = ["__proto__", "constructor", "Order", "order", "order ", "طلب"];
  const result = run(...ids.map(id => JSON.stringify({ id, at, status: 200, extra: "ignored" })));
  assert.deepEqual(result.groups.map(g => g.id), ids);
  assert.ok(!JSON.stringify(result).includes("ignored"));
});

test("reports physical lines without echoing invalid values or returning partial results", () => {
  const input = ["\uFEFF" + row("a", 100), "", "{bad-data", "  ", "null", "[]",
    row(42, 200), row(" ", 200), row("x", "200"), row("x", 599)].join("\r\n");
  const result = analyze(input);
  assert.deepEqual(result.errors.map(e => e.line), [3, 5, 6, 7, 8, 9]);
  assert.ok(result.errors.every(e => e.message && !e.message.includes("bad-data")));
  assert.deepEqual(result.groups, []);
  assert.equal(result.summary, null);
});

test("rejects calendar rollovers, invalid times, missing zones and sub-millisecond precision", () => {
  const invalid = [
    "2023-02-29T00:00:00Z", "2024-04-31T00:00:00Z", "2024-13-01T00:00:00Z",
    "2024-02-29T24:00:00Z", "2024-02-29T23:60:00Z", "2024-02-29T12:00:00",
    "2024-02-29T12:00:00+03:60", "2024-02-29T12:00:00.0001Z", null,
  ];
  const result = run(...invalid.map(t => row("x", 200, t)));
  assert.equal(result.errors.length, invalid.length);
  assert.ok(result.errors.every(e => e.message.startsWith("at ")));
});

test("accepts only integer HTTP codes or zero for a timeout", () => {
  const invalid = [-1, 1, 99, 600, 200.5, null, false, "0", [204]];
  assert.equal(run(...invalid.map(s => row("x", s))).errors.length, invalid.length);
  const result = run(...[0, 100, 199, 200, 299, 300, 599].map(s => row("x", s)));
  assert.deepEqual(result.groups[0].attempts.map(a => a.success),
    [false, false, false, true, true, false, false]);
});

test("bounds invalid and empty inputs", () => {
  for (const input of [null, "", "\n \t\r\n"]) {
    assert.equal(analyze(input).errors[0].line, 1);
  }
  assert.equal(analyze("{}\n".repeat(50)).errors.length, 20);
});

test("enforces the UTF-8 byte boundary, including multibyte characters", () => {
  const line = row("طلب", 200);
  const exact = line + " ".repeat(limits.bytes - Buffer.byteLength(line));
  assert.equal(analyze(exact).summary.attempts, 1);
  assert.match(analyze(exact + " ").errors[0].message, /2 MiB/);
});

test("counts nonempty lines toward the attempt limit", () => {
  const lines = (row("a", 204) + "\n\n").repeat(limits.attempts);
  assert.equal(analyze(lines).summary.attempts, 10_000);
  const error = analyze(lines + row("b", 503)).errors[0];
  assert.equal(error.line, 20_001);
  assert.match(error.message, /10,000/);
});

test("the plain browser script and CommonJS entry point agree", () => {
  const js = require("node:fs").readFileSync(require.resolve("../eventfold.js"), "utf8");
  const window = {};
  require("node:vm").runInNewContext(js, { window, TextEncoder });
  const line = row("a", 201);
  assert.deepEqual(JSON.parse(JSON.stringify(window.Eventfold.analyze(line))), analyze(line));
});
