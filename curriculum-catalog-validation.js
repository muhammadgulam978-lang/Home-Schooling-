const requiredColumns = ["board", "curriculum", "grade", "academicYear", "subject"];
const optionalColumns = [
  "bookTitle",
  "publisher",
  "edition",
  "isbn",
  "medium",
  "bookUrl",
  "subjectUrl",
  "syllabusUrl",
  "sourceLabel",
  "sourceUrl",
];
const allowedColumns = new Set([...requiredColumns, ...optionalColumns]);

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
    } else if (character === '"' && value.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(value.trim());
      value = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      value = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else {
      value += character;
    }
  }
  if (quoted) return null;
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function httpsUrl(value) {
  if (!value) return "";
  if (value.length > 500) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizeCurriculumCsv(input) {
  if (typeof input !== "string" || Buffer.byteLength(input, "utf8") > 2 * 1024 * 1024) return null;
  const rows = parseCsvRows(input.replace(/^\uFEFF/, ""));
  return normalizeCurriculumRows(rows);
}

function normalizeCurriculumRows(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 1001
      || rows.some((row) => !Array.isArray(row))) return null;
  const headers = rows[0];
  if (headers.some((header) => typeof header !== "string")) return null;
  if (new Set(headers).size !== headers.length
      || headers.some((header) => !allowedColumns.has(header))
      || requiredColumns.some((header) => !headers.includes(header))) return null;

  const entries = new Map();
  for (const [rowIndex, row] of rows.slice(1).entries()) {
    if (row.length !== headers.length) return null;
    const item = Object.fromEntries(headers.map((header, index) => [header, row[index]]));
    if (Object.values(item).some((value) => typeof value !== "string" || value.includes("\u0000"))) return null;
    const limits = {
      board: 120,
      curriculum: 160,
      grade: 60,
      academicYear: 20,
      subject: 120,
      bookTitle: 180,
      publisher: 120,
      edition: 80,
      isbn: 32,
      medium: 40,
      sourceLabel: 160,
    };
    for (const [field, maximum] of Object.entries(limits)) {
      if ((item[field] || "").length > maximum) return null;
    }
    if (requiredColumns.some((field) => !item[field])) return null;
    const syllabusUrl = httpsUrl(item.syllabusUrl || "");
    const sourceUrl = httpsUrl(item.sourceUrl || "");
    const bookUrl = httpsUrl(item.bookUrl || "");
    const subjectUrl = httpsUrl(item.subjectUrl || "");
    if (syllabusUrl === null || sourceUrl === null || bookUrl === null || subjectUrl === null) return null;

    const key = [item.board, item.curriculum, item.grade, item.academicYear].join("\u0000");
    let entry = entries.get(key);
    if (!entry) {
      entry = {
        board: item.board,
        curriculum: item.curriculum,
        grade: item.grade,
        academicYear: item.academicYear,
        syllabusUrl,
        sourceLabel: item.sourceLabel || "",
        sourceUrl,
        subjects: [],
      };
      entries.set(key, entry);
    } else if (entry.syllabusUrl !== syllabusUrl
        || entry.sourceLabel !== (item.sourceLabel || "")
        || entry.sourceUrl !== sourceUrl) {
      return null;
    }
    let subject = entry.subjects.find((candidate) => candidate.name === item.subject);
    if (!subject) {
      subject = { name: item.subject, books: [] };
      entry.subjects.push(subject);
    }
    if (subject.sourceUrl && subjectUrl && subject.sourceUrl !== subjectUrl) return null;
    if (subjectUrl) subject.sourceUrl = subjectUrl;
    if (item.bookTitle) {
      subject.books.push({
        title: item.bookTitle,
        publisher: item.publisher || "",
        edition: item.edition || "",
        isbn: item.isbn || "",
        medium: item.medium || "",
        sourceUrl: bookUrl,
      });
    } else if (item.publisher || item.edition || item.isbn) {
      return null;
    }
    if (entry.subjects.length > 120 || entry.subjects.some((value) => value.books.length > 30)) return null;
    if (rowIndex > 999) return null;
  }
  return [...entries.values()];
}

module.exports = { normalizeCurriculumCsv, normalizeCurriculumRows };
