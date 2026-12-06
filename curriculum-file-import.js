const { unzipSync, strFromU8 } = require("fflate");
const { parse: parseXml } = require("node-html-parser");
const { PDFParse } = require("pdf-parse");
const { normalizeCurriculumCsv, normalizeCurriculumRows } = require("./curriculum-catalog-validation");

const maximumWorkbookBytes = 10 * 1024 * 1024;
const maximumWorkbookExpandedBytes = 20 * 1024 * 1024;
const workbookNamespace = "xl/";
const canonicalPdfColumns = [
  "board", "curriculum", "grade", "academicYear", "subject", "bookTitle",
  "publisher", "edition", "isbn", "medium", "bookUrl", "syllabusUrl",
  "sourceLabel", "sourceUrl",
];
const pdfHeaderAliases = {
  board: ["board", "examinationboard"],
  curriculum: ["curriculum", "framework"],
  grade: ["grade", "class", "level"],
  academicYear: ["academicyear", "year", "session", "schoolyear"],
  subject: ["subject", "subjects", "subjectname"],
  bookTitle: ["book", "booktitle", "textbook", "textbooktitle", "title"],
  publisher: ["publisher", "publishername"],
  edition: ["edition", "bookedition"],
  isbn: ["isbn", "isbnnumber"],
  medium: ["medium", "language", "instructionmedium"],
  bookUrl: ["bookurl", "sourceurl", "link"],
};

function importError(message) {
  const error = new Error(message);
  error.name = "CurriculumImportError";
  return error;
}

function findZipDirectory(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22 || buffer.length > maximumWorkbookBytes) {
    throw importError("The Excel workbook is empty or larger than 10 MB.");
  }
  const minimumOffset = Math.max(0, buffer.length - 65557);
  let endOffset = -1;
  for (let offset = buffer.length - 22; offset >= minimumOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw importError("The Excel file is not a valid .xlsx workbook.");
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const directorySize = buffer.readUInt32LE(endOffset + 12);
  const directoryOffset = buffer.readUInt32LE(endOffset + 16);
  if (entryCount > 500 || directoryOffset + directorySize > endOffset) {
    throw importError("The Excel workbook contains too many or invalid archive entries.");
  }
  let cursor = directoryOffset;
  let expandedSize = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw importError("The Excel workbook contains an invalid ZIP directory.");
    }
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    if (uncompressedSize === 0xffffffff) throw importError("ZIP64 Excel workbooks are not supported.");
    expandedSize += uncompressedSize;
    if (expandedSize > maximumWorkbookExpandedBytes) {
      throw importError("The uncompressed Excel workbook exceeds the 20 MB import limit.");
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return expandedSize;
}

function workbookCellText(cell, sharedStrings) {
  if (cell.querySelector("f")) throw importError("Formula cells are not allowed in curriculum imports; paste their displayed values.");
  const type = cell.getAttribute("t") || "";
  if (type === "inlineStr") {
    return cell.querySelectorAll("t").map((text) => text.textContent).join("").trim();
  }
  const raw = cell.querySelector("v")?.textContent || "";
  if (type === "s") {
    const index = Number(raw);
    if (!Number.isInteger(index) || index < 0 || index >= sharedStrings.length) {
      throw importError("The Excel workbook contains an invalid shared-string reference.");
    }
    return sharedStrings[index];
  }
  return raw.trim();
}

function columnIndex(reference) {
  const letters = String(reference || "").match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
}

function normalizeWorkbook(buffer) {
  findZipDirectory(buffer);
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw importError("The Excel workbook could not be opened.");
  }
  const workbookBytes = files["xl/workbook.xml"];
  const relationshipsBytes = files["xl/_rels/workbook.xml.rels"];
  if (!workbookBytes || !relationshipsBytes) {
    throw importError("The Excel file does not contain a supported .xlsx workbook structure.");
  }
  const workbook = parseXml(strFromU8(workbookBytes), { lowerCaseTagName: true });
  const firstSheet = workbook.querySelector("sheet");
  const relationId = firstSheet?.getAttribute("r:id") || firstSheet?.getAttribute("id");
  const relationships = parseXml(strFromU8(relationshipsBytes), { lowerCaseTagName: true });
  const relation = relationships.querySelectorAll("relationship")
    .find((item) => item.getAttribute("id") === relationId);
  const target = relation?.getAttribute("target");
  if (!target || target.includes("..") || target.includes("\\")) {
    throw importError("The first Excel worksheet could not be located safely.");
  }
  const sheetPath = target.startsWith("/")
    ? target.slice(1)
    : `${workbookNamespace}${target.replace(/^\/+/, "")}`;
  if (!sheetPath.startsWith(workbookNamespace) || !files[sheetPath]) {
    throw importError("The first Excel worksheet is missing or uses an unsupported path.");
  }

  const strings = files["xl/sharedStrings.xml"]
    ? parseXml(strFromU8(files["xl/sharedStrings.xml"]), { lowerCaseTagName: true })
      .querySelectorAll("si")
      .map((item) => item.querySelectorAll("t").map((text) => text.textContent).join(""))
    : [];
  const sheet = parseXml(strFromU8(files[sheetPath]), { lowerCaseTagName: true });
  const rows = sheet.querySelectorAll("sheetdata > row").map((row) => {
    const values = [];
    for (const cell of row.querySelectorAll("c")) {
      const index = columnIndex(cell.getAttribute("r"));
      if (index < 0 || index >= 20) throw importError("The Excel sheet has too many columns or an invalid cell reference.");
      values[index] = workbookCellText(cell, strings);
    }
    return Array.from({ length: values.length }, (_, index) => values[index] || "");
  }).filter((row) => row.some(Boolean));
  if (!rows.length || rows.length > 1001) {
    throw importError("The first Excel worksheet must contain a header and no more than 1,000 data rows.");
  }
  return normalizeCurriculumRows(rows);
}

function normalizedPdfHeader(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pdfRowsToCurriculum(tables, metadata) {
  const rows = [canonicalPdfColumns];
  for (const page of tables || []) {
    for (const table of page.tables || []) {
      for (let headerIndex = 0; headerIndex < table.length; headerIndex += 1) {
        const header = (table[headerIndex] || []).map(normalizedPdfHeader);
        const columnIndexes = {};
        for (const [field, aliases] of Object.entries(pdfHeaderAliases)) {
          columnIndexes[field] = header.findIndex((column) => aliases.includes(column));
        }
        if (columnIndexes.subject < 0 || columnIndexes.bookTitle < 0) continue;
        for (const row of table.slice(headerIndex + 1)) {
          const value = (field) => {
            const index = columnIndexes[field];
            return index < 0 ? "" : String(row[index] || "").trim();
          };
          if (!value("subject") || !value("bookTitle")) continue;
          rows.push([
            value("board") || metadata.board || "",
            value("curriculum") || metadata.curriculum || "",
            value("grade") || metadata.grade || "",
            value("academicYear") || metadata.academicYear || "",
            value("subject"),
            value("bookTitle"),
            value("publisher"),
            value("edition"),
            value("isbn"),
            value("medium"),
            value("bookUrl") || metadata.sourceUrl || "",
            metadata.syllabusUrl || "",
            metadata.sourceLabel || "Uploaded PDF syllabus",
            metadata.sourceUrl || "",
          ]);
        }
        break;
      }
    }
  }
  if (rows.length === 1) {
    throw importError("No readable subject-and-book table was found. Scanned PDFs need OCR; text PDFs must include a table with Subject and Book/Title columns.");
  }
  const normalized = normalizeCurriculumRows(rows);
  if (!normalized) {
    throw importError("The PDF table was extracted, but its rows or source links were invalid. Check the grade, year, and HTTPS metadata.");
  }
  return normalized;
}

async function normalizeCurriculumUpload(buffer, extension, metadata = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw importError("The uploaded curriculum file is empty.");
  if (extension === ".csv") {
    const result = normalizeCurriculumCsv(buffer.toString("utf8"));
    if (!result) throw importError("CSV data is invalid. Use the documented columns, HTTPS source links, and no more than 1,000 data rows.");
    return { curricula: result, format: "csv" };
  }
  if (extension === ".xlsx") {
    const result = normalizeWorkbook(buffer);
    if (!result) throw importError("The first Excel worksheet does not match the documented curriculum columns.");
    return { curricula: result, format: "xlsx" };
  }
  if (extension === ".pdf") {
    if (!buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
      throw importError("The uploaded file does not have a valid PDF header.");
    }
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const info = await parser.getInfo();
      if (info.total > 100) {
        throw importError("PDF curriculum imports are limited to 100 pages. Split the document before importing.");
      }
      const extracted = await parser.getTable();
      return { curricula: pdfRowsToCurriculum(extracted.pages, metadata), format: "pdf" };
    } catch (error) {
      if (error.name === "CurriculumImportError") throw error;
      throw importError("Unable to extract a text table from this PDF. Scanned pages require OCR before import.");
    } finally {
      await parser.destroy();
    }
  }
  throw importError("Supported curriculum imports are CSV, XLSX, and text-based PDF. Convert legacy XLS files to XLSX or CSV.");
}

module.exports = {
  normalizeCurriculumUpload,
  normalizeWorkbook,
  pdfRowsToCurriculum,
};
