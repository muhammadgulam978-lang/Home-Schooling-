const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeHomeFamilyDetails } = require("../home-family-validation");

test("validates optional academic-plan hours and required plan fields", () => {
  const plan = {
    academicYear: "2026-27",
    semester: "Full year",
    curriculum: "Local",
    grade: "5",
    subjects: "Maths, English",
    annualGoal: "Build confidence",
  };
  assert.deepEqual(normalizeHomeFamilyDetails("academic_plan", plan), plan);
  assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, weeklyHours: 20 }).weeklyHours, 20);
  for (const weeklyHours of [0, 61, 2.5, "invalid"]) {
    assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, weeklyHours }), null);
  }
  assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, subjects: "" }), null);
  assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, extra: "unexpected" }), null);
});

test("validates custom curriculum booklists and HTTPS syllabus sources", () => {
  const plan = {
    academicYear: "2026-27",
    semester: "Full year",
    curriculum: "Custom school pathway",
    board: "Local school",
    schoolName: "Example school",
    grade: "5",
    subjects: "Mathematics\nEnglish",
    books: "Maths book · publisher · edition",
    syllabusUrl: "https://school.example/syllabus.pdf",
    sourceLabel: "School booklist",
    annualGoal: "Complete the year plan",
  };
  assert.deepEqual(normalizeHomeFamilyDetails("academic_plan", plan), plan);
  assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, syllabusUrl: "http://school.example/syllabus.pdf" }), null);
  assert.equal(normalizeHomeFamilyDetails("academic_plan", { ...plan, books: "x".repeat(3001) }), null);
});

test("validates family submission details and calendar dates", () => {
  assert.deepEqual(
    normalizeHomeFamilyDetails("profile", { grade: "5", curriculum: "Local", note: "  Learns by doing  " }),
    { grade: "5", curriculum: "Local", note: "Learns by doing" },
  );
  assert.equal(
    normalizeHomeFamilyDetails("profile", { grade: "5", curriculum: "x".repeat(121) }),
    null,
  );
  assert.deepEqual(
    normalizeHomeFamilyDetails("portfolio_activity", {
      area: "Reading",
      minutes: 45,
      activityDate: "2024-02-29",
    }),
    { area: "Reading", minutes: 45, activityDate: "2024-02-29" },
  );
  assert.equal(
    normalizeHomeFamilyDetails("portfolio_activity", { area: "Reading", minutes: 601 }),
    null,
  );
  assert.equal(
    normalizeHomeFamilyDetails("portfolio_activity", { area: "Reading", activityDate: "2025-02-29" }),
    null,
  );
  assert.equal(normalizeHomeFamilyDetails("unknown", {}), null);
});

test("validates competition entries and experiential projects", () => {
  assert.deepEqual(
    normalizeHomeFamilyDetails("competition_entry", {
      competition: "Math Challenge",
      category: "Mathematics",
      ageGroup: "Grades 5-6",
      note: "  Guardian to review  ",
    }),
    {
      competition: "Math Challenge",
      category: "Mathematics",
      ageGroup: "Grades 5-6",
      note: "Guardian to review",
    },
  );
  assert.equal(
    normalizeHomeFamilyDetails("competition_entry", {
      competition: "x".repeat(121),
      category: "Mathematics",
      ageGroup: "Grades 5-6",
    }),
    null,
  );
  assert.deepEqual(
    normalizeHomeFamilyDetails("experiential_project", {
      category: "Science experiment",
      goal: "Compare two observations",
      skills: "Observation and reflection",
    }),
    {
      category: "Science experiment",
      goal: "Compare two observations",
      skills: "Observation and reflection",
    },
  );
  assert.equal(
    normalizeHomeFamilyDetails("experiential_project", {
      category: "Coding",
      goal: "",
      skills: "Planning",
    }),
    null,
  );
});
