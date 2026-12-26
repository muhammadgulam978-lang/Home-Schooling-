"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const JSZip = require("jszip");
const mammoth = require("mammoth");
const { PDFParse } = require("pdf-parse");
const { exportDocument, normalizeDocument, isRtl } = require("../document-export");

const plan = {
  title: "Adding fractions",
  subtitle: "Lesson plan",
  fileName: "Lesson plan: Adding / fractions?",
  meta: [["Learners", "Ayaan"], ["Chapter", ""]],
  blocks: [
    { type: "heading", text: "Objectives" },
    { type: "list", items: ["Add like fractions", "کسور کو جمع کریں"] },
    { type: "heading", text: "Results" },
    { type: "table", primary: true, head: ["Learner", "Score", "Note"], rows: [["Ayaan", 8, "=HYPERLINK(\"x\")"], ["Sana", 9, "Good, <b>neat</b>"]] },
  ],
};

async function pdfText(body) {
  const parser = new PDFParse({ data: new Uint8Array(body) });
  try {
    return await parser.getText();
  } finally {
    await parser.destroy();
  }
}

test("PDF is a real PDF with the document's text", async () => {
  const file = await exportDocument("pdf", plan);
  assert.equal(file.mimeType, "application/pdf");
  assert.equal(file.fileName, "Lesson plan Adding fractions.pdf");
  assert.equal(file.body.subarray(0, 5).toString(), "%PDF-");
  const { text } = await pdfText(file.body);
  for (const words of ["Adding fractions", "Objectives", "Add like fractions", "Ayaan", "Page 1 of 1"]) assert.ok(text.includes(words), words);
});

test("long tables run over several PDF pages without losing rows", async () => {
  const rows = Array.from({ length: 120 }, (_, index) => [`Row${index}`, index, index === 50 ? "word ".repeat(900) : "ok"]);
  const file = await exportDocument("pdf", { title: "Long", blocks: [{ type: "table", head: ["Name", "Number", "Note"], rows }] });
  const { text, total } = await pdfText(file.body);
  assert.ok(total > 3);
  for (const [name] of rows) assert.ok(new RegExp(`${name}\\b`).test(text), name);
  assert.equal(text.match(/\bword\b/g).length, 900);
});

test("Word file opens and holds the text, including Urdu", async () => {
  const file = await exportDocument("docx", plan);
  const { value } = await mammoth.extractRawText({ buffer: file.body });
  for (const words of ["Adding fractions", "کسور کو جمع کریں", "Good, <b>neat</b>"]) assert.ok(value.includes(words), words);
});

test("Excel file keeps numbers as numbers and text as text", async () => {
  const zip = await JSZip.loadAsync((await exportDocument("xlsx", plan)).body);
  assert.match(await zip.file("xl/workbook.xml").async("string"), /name="Summary".*name="Results"/);
  const sheet = await zip.file("xl/worksheets/sheet2.xml").async("string");
  assert.match(sheet, /<c r="B2" s="4"><v>8<\/v><\/c>/);
  assert.match(sheet, /&lt;b&gt;neat/);
  assert.doesNotMatch(sheet, /<f>/);
});

test("CSV holds only the main table and cannot start a formula", async () => {
  const csv = (await exportDocument("csv", plan)).body.toString("utf8");
  assert.equal(csv, "\uFEFFLearner,Score,Note\r\nAyaan,8,\"'=HYPERLINK(\"\"x\"\")\"\r\nSana,9,\"Good, <b>neat</b>\"\r\n");
});

test("web page escapes markup and text file lists everything", async () => {
  const html = (await exportDocument("html", plan)).body.toString("utf8");
  assert.ok(html.includes("Good, &lt;b&gt;neat&lt;/b&gt;"));
  const text = (await exportDocument("txt", plan)).body.toString("utf8");
  assert.ok(text.includes("- Learner: Ayaan | Score: 8"));
});

test("photos go into PDF, Word and web page; anything that is not a JPEG is left out", async () => {
  const jpeg = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  const document = {
    title: "Portfolio",
    blocks: [{ type: "images", items: [
      { data: `data:image/jpeg;base64,${jpeg}`, width: 1, height: 1, caption: "Volcano" },
      { data: "data:image/svg+xml;base64,PHN2Zz4=", width: 1, height: 1, caption: "No" },
    ] }],
  };
  assert.equal(normalizeDocument(document).blocks[0].items.length, 1);
  assert.ok((await exportDocument("pdf", document)).body.includes("/Image"));
  const zip = await JSZip.loadAsync((await exportDocument("docx", document)).body);
  assert.ok(Object.keys(zip.files).some((name) => /^word\/media\/.+\.jpg$/.test(name)));
  assert.ok((await exportDocument("html", document)).body.includes("data:image/jpeg"));
});

test("bad requests are refused with a clear message", async () => {
  await assert.rejects(exportDocument("exe", plan), /Choose PDF, Word/);
  await assert.rejects(exportDocument("__proto__", plan), /Choose PDF, Word/);
  await assert.rejects(exportDocument("pdf", null), /nothing to export/);
  await assert.rejects(exportDocument("pdf", { title: "A", blocks: [{ type: "script" }] }), /can't be exported/);
  await assert.rejects(exportDocument("csv", { title: "A", blocks: [{ type: "table", head: ["A"], rows: Array(5001).fill(["x"]) }] }), /too large/);
});

test("text direction follows the first letter", () => {
  assert.equal(isRtl("12 کسور plus"), true);
  assert.equal(isRtl("Fractions کسور"), false);
});
