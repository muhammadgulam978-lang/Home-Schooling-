const test = require("node:test");
const assert = require("node:assert/strict");
const { strToU8, zipSync } = require("fflate");
const {
  normalizeCurriculumUpload,
  normalizeWorkbook,
  pdfRowsToCurriculum,
} = require("../curriculum-file-import");

function workbookBuffer({ formula = false } = {}) {
  const headers = ["board", "curriculum", "grade", "academicYear", "subject", "bookTitle"];
  const values = ["BSEK", "Matric", "Grade 9", "2026-27", "Mathematics", "Algebra"];
  const cell = (column, row, value, asFormula) => asFormula
    ? `<c r="${column}${row}"><f>1+1</f><v>2</v></c>`
    : `<c r="${column}${row}" t="inlineStr"><is><t>${value}</t></is></c>`;
  const head = headers.map((value, index) => cell(String.fromCharCode(65 + index), 1, value, false)).join("");
  const data = values.map((value, index) => cell(String.fromCharCode(65 + index), 2, value, formula && index === 5)).join("");
  return Buffer.from(zipSync({
    "xl/workbook.xml": strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Catalog" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData><row r="1">${head}</row><row r="2">${data}</row></sheetData></worksheet>`),
  }));
}

test("imports an XLSX first worksheet and normalizes blank cells", () => {
  const result = normalizeWorkbook(workbookBuffer());
  assert.equal(result.length, 1);
  assert.equal(result[0].subjects[0].books[0].title, "Algebra");
});

test("rejects formulas in curriculum workbooks", () => {
  assert.throws(() => normalizeWorkbook(workbookBuffer({ formula: true })), /Formula cells are not allowed/);
});

test("maps text-PDF tables using supplied grade metadata and keeps official book sources", () => {
  const result = pdfRowsToCurriculum([{
    tables: [[
      ["Subject", "Book Title", "Medium"],
      ["Mathematics", "Algebra IX", "English"],
    ]],
  }], {
    board: "BSEK",
    curriculum: "Matric",
    grade: "Grade 9",
    academicYear: "2026-27",
    sourceUrl: "https://example.org/books",
    sourceLabel: "Official list",
  });
  assert.equal(result[0].subjects[0].name, "Mathematics");
  assert.deepEqual(result[0].subjects[0].books[0], {
    title: "Algebra IX",
    publisher: "",
    edition: "",
    isbn: "",
    medium: "English",
    sourceUrl: "https://example.org/books",
  });
});

test("rejects PDF tables without recognizable subject and title headers", () => {
  assert.throws(
    () => pdfRowsToCurriculum([{ tables: [[["Grade", "Content"], ["IX", "Algebra"]]] }], {}),
    /No readable subject-and-book table/,
  );
});

test("dispatches CSV uploads through the shared normalized-row pipeline", async () => {
  const csv = Buffer.from([
    "board,curriculum,grade,academicYear,subject,bookTitle",
    "BSEK,Matric,Grade 9,2026-27,Mathematics,Algebra",
  ].join("\n"));
  const result = await normalizeCurriculumUpload(csv, ".csv");
  assert.equal(result.format, "csv");
  assert.equal(result.curricula[0].subjects[0].books[0].title, "Algebra");
});
