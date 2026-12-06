const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { normalizeCurriculumCsv, normalizeCurriculumRows } = require("../curriculum-catalog-validation");

const headers = "board,curriculum,grade,academicYear,subject,bookTitle,publisher,edition,isbn,syllabusUrl,sourceLabel,sourceUrl";

test("groups curriculum CSV rows by board, grade, and year with books per subject", () => {
  const result = normalizeCurriculumCsv([
    headers,
    'BSEK,Matric,Grade 9,2026-27,Mathematics,"Algebra, Book 1",STBB,2025,9781234567890,https://example.org/syllabus,Official syllabus,https://example.org/source',
    'BSEK,Matric,Grade 9,2026-27,English,,,,,https://example.org/syllabus,Official syllabus,https://example.org/source',
  ].join("\n"));
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].subjects, [
    { name: "Mathematics", books: [{ title: "Algebra, Book 1", publisher: "STBB", edition: "2025", isbn: "9781234567890", medium: "", sourceUrl: "" }] },
    { name: "English", books: [] },
  ]);
});

test("rejects malformed, incomplete, unsafe-source, and oversized imports", () => {
  assert.equal(normalizeCurriculumCsv(`${headers}\n"BSEK,Matric`), null);
  assert.equal(normalizeCurriculumCsv(`${headers}\nBSEK,Matric,Grade 9,2026-27,Math,,,,,http://example.org/syllabus,,`), null);
  assert.equal(normalizeCurriculumCsv(`${headers}\nBSEK,Matric,Grade 9,2026-27,Math,,,,,https://user:pass@example.org/syllabus,,`), null);
  assert.equal(normalizeCurriculumCsv(`${headers}\nBSEK,Matric,Grade 9,2026-27,,,,,,,,`), null);
  assert.equal(normalizeCurriculumCsv("x".repeat(2 * 1024 * 1024 + 1)), null);
});

test("keeps a validated official subject URL and supports large qualification subject lists", () => {
  const rows = [["board", "curriculum", "grade", "academicYear", "subject", "subjectUrl"]];
  for (let index = 0; index < 105; index += 1) {
    rows.push([
      "Cambridge International",
      "Cambridge IGCSE",
      "IGCSE subject directory",
      "Unspecified",
      `Subject ${index + 1}`,
      `https://example.org/subjects/${index + 1}`,
    ]);
  }
  const result = normalizeCurriculumRows(rows);
  assert.equal(result[0].subjects.length, 105);
  assert.equal(result[0].subjects[0].sourceUrl, "https://example.org/subjects/1");
  rows.push(["Cambridge International", "Cambridge IGCSE", "IGCSE subject directory", "Unspecified", "Subject 106", ""]);
  for (let index = 106; index < 121; index += 1) {
    rows.push(["Cambridge International", "Cambridge IGCSE", "IGCSE subject directory", "Unspecified", `Subject ${index + 1}`, ""]);
  }
  assert.equal(normalizeCurriculumRows(rows), null);
});

test("official curriculum snapshot is importable and keeps board data as linked subject drafts", () => {
  const csv = fs.readFileSync(path.join(__dirname, "..", "curriculum-catalog-official-snapshot.csv"), "utf8");
  const curricula = normalizeCurriculumCsv(csv);

  assert.equal(curricula.length, 34);
  assert.equal(curricula.reduce((total, entry) => total + entry.subjects.length, 0), 576);
  assert.equal(curricula
    .filter((entry) => entry.board.includes("BIEK") || entry.board.includes("FBISE") || entry.board.includes("AKU-EB"))
    .reduce((total, entry) => total + entry.subjects.length, 0), 267);
  assert.ok(curricula
    .filter((entry) => /Cambridge|Pearson|College Board|England/i.test(entry.board))
    .every((entry) => entry.subjects.every((subject) => subject.books.length === 0 && subject.sourceUrl.startsWith("https://"))));
});
