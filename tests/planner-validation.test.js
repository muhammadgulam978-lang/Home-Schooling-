const test = require("node:test");
const assert = require("node:assert/strict");
const { isPlannerDate, isPlannerDateTime } = require("../planner-validation");

test("validates real calendar dates, including leap years", () => {
  assert.equal(isPlannerDate("2024-02-29"), true);
  assert.equal(isPlannerDate("2025-02-29"), false);
  assert.equal(isPlannerDate("2025-02-31"), false);
  assert.equal(isPlannerDate("2025-13-01"), false);
  assert.equal(isPlannerDate("0000-01-01"), false);
  assert.equal(isPlannerDate("", true), true);
  assert.equal(isPlannerDate("", false), false);
});

test("rejects normalized invalid dates and malformed activity timestamps", () => {
  assert.equal(isPlannerDateTime("2024-02-29T12:30:00.000Z"), true);
  assert.equal(isPlannerDateTime("2025-02-31T12:30:00.000Z"), false);
  assert.equal(isPlannerDateTime("2025-02-28T25:30:00.000Z"), false);
  assert.equal(isPlannerDateTime("2025-02-28T12:30"), false);
});
