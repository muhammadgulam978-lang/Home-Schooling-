const test = require("node:test");
const assert = require("node:assert/strict");
const { courseCodeFor, buildLibraryCourse, courseMatch, sortCatalog } = require("../academy-courses");

const subject = { id: "sub-sci", name: "General Science" };
const board = { slug: "sindh", name: "Sindh (STBB / BSEK)" };
const book = { title: "General Science 5", medium: "English", edition: "2024", official_url: "https://stbb.edu.pk/sci5.pdf" };

test("course code: readable, safe and within 64 characters", () => {
  const code = courseCodeFor({ boardSlug: "sindh", gradeCode: "class-5", subjectName: "General Science" }, "4f2a");
  assert.equal(code, "SINDH-C5-GENERAL-SCIENCE-4F2A");
  assert.match(code, /^[A-Z0-9_-]{3,64}$/);
  assert.match(courseCodeFor({ boardSlug: "federal", gradeCode: "kg", subjectName: "Translation of the Holy Quran & more" }, "ab12"), /^[A-Z0-9_-]{3,64}$/);
});

test("from library: one draft lesson per chapter with topics and objectives", () => {
  const built = buildLibraryCourse({
    subject, board, gradeCode: "class-5", book,
    chapters: [
      { number: 1, title: "Living things", topics: ["Plants", "Animals"], objectives: [{ code: "1.1", text: "Name living things" }] },
      { number: 2, title: "Matter", topics: [], objectives: [] },
    ],
  });
  assert.equal(built.course.title, "General Science · Class 5");
  assert.equal(built.course.librarySubjectId, "sub-sci");
  assert.equal(built.course.gradeCode, "class-5");
  assert.equal(built.lessons.length, 2);
  assert.deepEqual(built.lessons.map((lesson) => lesson.sequence), [1, 2]);
  assert.equal(built.lessons[0].title, "Chapter 1: Living things");
  assert.deepEqual(built.lessons[0].objectives, ["1.1 Name living things"]);
  assert.match(built.lessons[0].content, /• Plants/);
  assert.equal(built.lessons[0].sourceUrl, "https://stbb.edu.pk/sci5.pdf");
  assert.equal(built.lessons[0].sourceEdition, "2024 · English medium");
  assert.ok(built.lessons[1].content.length > 20);
});

test("from library: no book or no chapters is refused with a reason", () => {
  assert.match(buildLibraryCourse({ subject, board, gradeCode: "class-5", book: null, chapters: [] }).error, /no approved textbook/);
  assert.match(buildLibraryCourse({ subject, board, gradeCode: "class-5", book, chapters: [] }).error, /no approved chapters/);
  assert.equal(buildLibraryCourse({ subject, board, gradeCode: "class-5", book: { ...book, official_url: "http://x" }, chapters: [{ number: 1, title: "A" }] }).lessons[0].sourceUrl, "");
});

const ayesha = { boardSlug: "sindh", gradeCode: "class-5", subjectIds: ["sub-sci"], subjects: ["General Science", "Maths"] };

test("catalog match: same class, and the learner's subjects", () => {
  assert.deepEqual(courseMatch({ board_slug: "sindh", grade_code: "class-5", subject: "General Science", library_subject_id: "sub-sci" }, ayesha), { forClass: true, forSubject: true });
  assert.deepEqual(courseMatch({ grade: "Class 5", subject: "Mathematics" }, ayesha), { forClass: true, forSubject: true });
  assert.deepEqual(courseMatch({ grade: "Grade 5", subject: "Art" }, ayesha), { forClass: true, forSubject: false });
  assert.deepEqual(courseMatch({ board_slug: "federal", grade_code: "class-5", subject: "General Science" }, ayesha), { forClass: false, forSubject: false });
  assert.deepEqual(courseMatch({ grade: "Class 6", subject: "General Science" }, ayesha), { forClass: false, forSubject: false });
  assert.deepEqual(courseMatch({ grade: "Class 5", subject: "Science" }, null), { forClass: false, forSubject: false });
});

test("catalog order: the learner's subjects, then their class, then the rest", () => {
  const sorted = sortCatalog([
    { title: "Other class", grade: "Class 8", subject: "Urdu", updated_at: "2026-12-26" },
    { title: "Same class", grade: "Class 5", subject: "Art", updated_at: "2026-12-20" },
    { title: "My subject", grade: "Class 5", subject: "Maths", updated_at: "2026-12-01" },
  ], ayesha);
  assert.deepEqual(sorted.map((course) => course.title), ["My subject", "Same class", "Other class"]);
  assert.equal(sorted[0].forSubject, true);
});
