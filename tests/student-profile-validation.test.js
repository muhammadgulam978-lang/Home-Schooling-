const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateAge,
  normalizeDateOfBirth,
  normalizeStudentProfile,
} = require("../student-profile-validation");

test("validates calendar dates and rejects future dates of birth", () => {
  const today = new Date("2025-03-01T00:00:00.000Z");
  assert.equal(normalizeDateOfBirth("2012-02-29", today), "2012-02-29");
  assert.equal(normalizeDateOfBirth("2011-02-29", today), null);
  assert.equal(normalizeDateOfBirth("2025-03-02", today), null);
  assert.equal(normalizeDateOfBirth("2012-2-09", today), null);
});

test("calculates age correctly before and on a birthday", () => {
  assert.equal(calculateAge("2012-03-02", new Date("2025-03-01T00:00:00.000Z")), 12);
  assert.equal(calculateAge("2012-03-01", new Date("2025-03-01T00:00:00.000Z")), 13);
  assert.equal(calculateAge("not-a-date", new Date("2025-03-01T00:00:00.000Z")), null);
});

test("normalizes the parent-provided academic profile and explicit leaderboard consent", () => {
  const input = {
    dateOfBirth: "2014-06-15",
    board: "Sindh Board",
    curriculum: "Local",
    grade: "5",
    academicYear: "2025-26",
    subjects: "Mathematics, English\nMathematics",
    leaderboardDisplayName: "Ayaan S",
    leaderboardOptIn: "true",
  };
  const profile = normalizeStudentProfile(input);
  assert.deepEqual(profile.academicProfile.subjects, ["Mathematics", "English"]);
  assert.equal(profile.leaderboardOptIn, true);
  assert.equal(normalizeStudentProfile({ ...input, dateOfBirth: "2030-01-01" }), null);
  assert.equal(normalizeStudentProfile({ ...input, leaderboardDisplayName: "" }), null);
  assert.equal(normalizeStudentProfile({ ...input, leaderboardOptIn: "false", leaderboardDisplayName: "" }).leaderboardOptIn, false);
});
