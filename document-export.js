"use strict";

// Download and export: turns one document (title, facts and blocks) into a real file.
//   POST /api/documents/export { format, document }  →  PDF, Word, Excel, CSV, web page or text
// The browser builds the document from records the signed-in person already has on screen
// (client/components/document-download.js), so nothing extra is read here and nothing is stored.
//
// document = { title, subtitle, fileName, meta: [[label, value]], blocks: [...], footer }
// block    = { type: "heading", text } | { type: "text", text, label? } | { type: "list", items, ordered? }
//          | { type: "stats", items: [[label, value]] } | { type: "table", head, rows, primary? }
//          | { type: "images", items: [{ data: "data:image/jpeg;base64,…", width, height, caption }] }
//          | { type: "charts", items: [{ kind: "bars" | "donut" | "stacked", title, data, … }] }
//          | { type: "week", days: [{ label, items: [{ title, time, type, status, tone }] }] }
// lessons  = lesson plans for the lesson template (PDF, Word, web page). Blocks marked inLesson say the
//            same thing in words, for the formats without the template.
// A table marked tiles (label, value) is drawn as number tiles in the PDF.
// A table marked primary is the document's data: CSV files then hold only that table.
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const docx = require("docx");
const JSZip = require("jszip");
const { renderPdf, lessonParts, isRtl, fitImage, colors, tones, logo, slogan, chartKinds } = require("./document-pdf");

const formats = {
  pdf: { extension: "pdf", mimeType: "application/pdf" },
  docx: { extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xlsx: { extension: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  csv: { extension: "csv", mimeType: "text/csv; charset=utf-8" },
  html: { extension: "html", mimeType: "text/html; charset=utf-8" },
  txt: { extension: "txt", mimeType: "text/plain; charset=utf-8" },
};

const limits = { blocks: 3000, items: 1000, rows: 5000, columns: 20, cells: 100000, images: 40, imageBytes: 400000, text: 20000 };

/* ================= Checking the document ================= */

class ExportError extends Error {}

// Control characters are not allowed in Word and Excel files, and halves of emoji break them.
function clean(value, max = limits.text) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .slice(0, max)
    .toWellFormed()
    .trim();
}

const cellValue = (value) => (typeof value === "number" && Number.isFinite(value) ? value : clean(value));
const listOf = (value, max, what) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ExportError(`The ${what} could not be read.`);
  if (value.length > max) throw new ExportError(`This document is too large to export (${what}).`);
  return value;
};
const pairs = (value, what) => listOf(value, 60, what)
  .filter((pair) => Array.isArray(pair))
  .map(([label, text]) => [clean(label, 200), clean(text, 2000)])
  .filter(([label, text]) => label && text);

// Photos arrive as small JPEGs made by the browser; anything else is left out.
function readImage(image) {
  const encoded = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(image?.data || ""))?.[1];
  const [width, height] = [Number(image?.width), Number(image?.height)];
  if (!encoded || !(width >= 1 && width <= 4000 && height >= 1 && height <= 4000)) return null;
  const data = Buffer.from(encoded, "base64");
  if (data.length > limits.imageBytes || data[0] !== 0xff || data[1] !== 0xd8) return null;
  return { data, width, height, caption: clean(image.caption, 200) };
}

// Charts repeat numbers that are also in the document's tables, so only the PDF and the web page draw them.
const amount = (value) => Math.max(0, Math.min(1e9, Number(value) || 0));
const toneName = (value, fallback) => (Object.hasOwn(tones, value) ? value : fallback);

function readChart(chart) {
  const kind = String(chart?.kind || "");
  if (!chartKinds.includes(kind)) throw new ExportError("The document has a chart that can't be exported.");
  const series = listOf(chart.series, 4, "chart").map((item, index) => ({ name: clean(item?.name, 60), tone: toneName(item?.tone, ["one", "two", "three", "four"][index]) }));
  const data = listOf(chart.data, 12, "chart").map((row, index) => ({
    label: clean(row?.label, 100) || "–", value: amount(row?.value), display: clean(row?.display, 30) || String(amount(row?.value)),
    tone: toneName(row?.tone, kind === "donut" ? ["one", "two", "three", "four", "neutral"][Math.min(index, 4)] : ""),
    values: series.map((_, at) => amount(row?.values?.[at])),
  }));
  const some = data.some((row) => row.value > 0 || row.values.some((value) => value > 0));
  if (!some || (kind === "stacked" && !series.length)) return null;
  return { kind, title: clean(chart.title, 80) || "Chart", note: clean(chart.note, 120), center: clean(chart.center, 12), tone: toneName(chart.tone, "one"), max: amount(chart.max), series, data };
}

const words = (value, max = 60) => listOf(value, max, "lesson").map((item) => clean(item, 4000)).filter(Boolean);

function readLesson(lesson) {
  return {
    title: clean(lesson?.title, 300) || "Lesson", kind: clean(lesson?.kind, 40), duration: clean(lesson?.duration, 40),
    // Empty facts stay: the template leaves a line to write on.
    facts: listOf(lesson?.facts, 12, "lesson").map((pair) => [clean(pair?.[0], 40), clean(pair?.[1], 400)]).filter(([label]) => label),
    objectives: words(lesson?.objectives), resources: words(lesson?.resources),
    steps: listOf(lesson?.steps, 40, "lesson").map((step) => ({ title: clean(step?.title, 200) || "Step", minutes: amount(step?.minutes), detail: clean(step?.detail, 6000) })),
    struggle: clean(lesson?.struggle, 4000), challenge: clean(lesson?.challenge, 4000), homework: clean(lesson?.homework, 4000), tip: clean(lesson?.tip, 4000),
    success: words(lesson?.success), challenges: words(lesson?.challenges), forward: words(lesson?.forward),
  };
}

function normalizeDocument(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ExportError("There is nothing to export.");
  const title = clean(input.title, 300);
  if (!title) throw new ExportError("The document needs a title.");
  let cells = 0;
  let images = 0;
  const blocks = [];
  for (const block of listOf(input.blocks, limits.blocks, "sections")) {
    const before = blocks.length;
    if (block?.type === "heading" || block?.type === "text") {
      const text = clean(block.text);
      if (text) blocks.push({ type: block.type, text, label: clean(block.label, 200) });
    } else if (block?.type === "list") {
      const items = listOf(block.items, limits.items, "list").map((item) => clean(item)).filter(Boolean);
      if (items.length) blocks.push({ type: "list", items, ordered: Boolean(block.ordered) });
    } else if (block?.type === "stats") {
      const items = pairs(block.items, "numbers");
      if (items.length) blocks.push({ type: "stats", items });
    } else if (block?.type === "images") {
      const items = listOf(block.items, limits.images, "photos").map(readImage).filter(Boolean);
      images += items.length;
      if (images > limits.images) throw new ExportError("This document is too large to export (photos).");
      if (items.length) blocks.push({ type: "images", items });
    } else if (block?.type === "charts") {
      const items = listOf(block.items, 12, "charts").map(readChart).filter(Boolean);
      if (items.length) blocks.push({ type: "charts", items });
    } else if (block?.type === "week") {
      const days = listOf(block.days, 7, "week").map((day) => ({
        label: clean(day?.label, 30),
        items: listOf(day?.items, 40, "week").map((item) => ({ title: clean(item?.title, 300) || "–", time: clean(item?.time, 20), type: clean(item?.type, 40), status: clean(item?.status, 40), tone: ["good", "info", "warn", "bad", "violet"].includes(item?.tone) ? item.tone : "neutral" })),
      }));
      if (days.length) blocks.push({ type: "week", days });
    } else if (block?.type === "table") {
      const head = listOf(block.head, limits.columns, "table columns").map((cell) => clean(cell, 200));
      if (!head.length) throw new ExportError("A table needs column names.");
      const rows = listOf(block.rows, limits.rows, "table rows")
        .map((row) => head.map((_, index) => cellValue(Array.isArray(row) ? row[index] : "")));
      cells += rows.length * head.length;
      if (cells > limits.cells) throw new ExportError("This document is too large to export (table rows).");
      if (rows.length) blocks.push({ type: "table", head, rows, primary: Boolean(block.primary), tiles: Boolean(block.tiles) });
    } else {
      throw new ExportError("The document has a section that can't be exported.");
    }
    if (block.inLesson && blocks.length > before) blocks.at(-1).inLesson = true;
  }
  return {
    title,
    subtitle: clean(input.subtitle, 300),
    fileName: clean(input.fileName, 120) || title,
    meta: pairs(input.meta, "details"),
    blocks,
    lessons: listOf(input.lessons, 100, "lessons").map(readLesson),
    footer: clean(input.footer, 600),
  };
}

/* ================= Word ================= */

function renderDocx(document) {
  const { Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, HeadingLevel, AlignmentType, Footer, PageNumber, PageOrientation, LevelFormat } = docx;
  const hex = (color) => color.slice(1);
  const paragraph = (value, run = {}, options = {}) => {
    const rtl = isRtl(value);
    const lines = String(value).split("\n");
    return new Paragraph({
      ...options, bidirectional: rtl,
      children: lines.map((text, index) => new TextRun({ text, break: index ? 1 : 0, rightToLeft: rtl, ...run })),
    });
  };
  const line = { style: BorderStyle.SINGLE, size: 4, color: hex(colors.line) };
  const borders = { top: line, bottom: line, left: line, right: line };
  const landscape = document.blocks.some((block) => block.type === "table" && block.head.length > 7);
  const contentWidth = (landscape ? 16838 : 11906) - 1700;
  const table = (head, rows) => {
    const size = head.length > 7 ? 15 : 19;
    const lengths = head.map((label, index) => Math.min(60, Math.max(8, String(label).length, ...rows.slice(0, 300).map((row) => String(row[index]).length))));
    const totalLength = lengths.reduce((sum, value) => sum + value, 0);
    const widths = lengths.map((value) => Math.floor((value * contentWidth) / totalLength));
    const cell = (value, index, heading) => new TableCell({
      borders, width: { size: widths[index], type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
      shading: heading ? { type: ShadingType.CLEAR, color: "auto", fill: hex(colors.navy) } : undefined,
      children: [paragraph(value === "" ? "–" : value, { size, bold: heading, color: heading ? "FFFFFF" : undefined })],
    });
    return new Table({
      width: { size: contentWidth, type: WidthType.DXA }, columnWidths: widths,
      rows: [new TableRow({ tableHeader: true, children: head.map((label, index) => cell(label, index, true)) }),
        ...rows.map((row) => new TableRow({ cantSplit: true, children: row.map((value, index) => cell(value, index, false)) }))],
    });
  };

  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = { top: none, bottom: none, left: none, right: none };
  // A table of coloured or white boxes: rows of [width share, fill, paragraphs, borders?].
  const boxes = (rows, header = false) => {
    const widthOf = (share) => Math.floor(share * contentWidth);
    return new Table({
      width: { size: contentWidth, type: WidthType.DXA }, columnWidths: rows[0].map(([share]) => widthOf(share)),
      rows: rows.map((row, index) => new TableRow({ tableHeader: header && !index, children: row.map(([share, fill, content, edges = borders]) => new TableCell({
        width: { size: widthOf(share), type: WidthType.DXA }, borders: edges, margins: { top: 90, bottom: 90, left: 140, right: 140 }, verticalAlign: edges === noBorders ? "center" : "top",
        shading: { type: ShadingType.CLEAR, color: "auto", fill: hex(fill) }, children: content,
      })) })),
    });
  };
  const gap = (after = 100) => new Paragraph({ spacing: { after }, children: [] });
  const white = { color: "FFFFFF", bold: true };
  const banner = (title, detail) => [boxes([[
    [0.15, colors.navy, [new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png", data: logo, transformation: { width: 66, height: 66 } })] })], noBorders],
    [0.85, colors.navy, [paragraph(`EDUPILOT HOME SCHOOLING  ·  ${slogan}`, { bold: true, size: 15, color: "7FE3DE" }), paragraph(title, { ...white, size: 36 }, { heading: HeadingLevel.TITLE }), ...(detail ? [paragraph(detail, { size: 19, color: "D6E4FF" })] : [])], noBorders],
  ]]), gap()];
  const facts = (list) => {
    const cells = list.map(([label, value]) => [0.5, "#fff9ec", [new Paragraph({ children: [new TextRun({ text: `${label}: `, bold: true, size: 18, color: hex(colors.brand) }), new TextRun({ text: value, bold: true, rightToLeft: isRtl(value) })] })]]);
    if (cells.length % 2) cells.push([0.5, "#fff9ec", [paragraph("")]]);
    return Array.from({ length: cells.length / 2 }, (_, index) => cells.slice(index * 2, index * 2 + 2));
  };
  // The lesson template as editable tables. Empty parts keep room to type in.
  const lessonTables = (lesson) => {
    const parts = lessonParts(lesson);
    const points = (items) => (items.length ? items.map((item) => paragraph(isRtl(item) ? item : `•  ${item}`, { size: 20 }, { spacing: { after: 40 } })) : [paragraph(""), paragraph("")]);
    const row = (color, title, content) => [[0.27, color, [paragraph(title, { ...white, size: 19 })]], [0.73, "#ffffff", content]];
    const plain = (text) => (text ? [paragraph(text, { size: 20 })] : [paragraph(""), paragraph("")]);
    const activities = parts.activities.length ? parts.activities : Array.from({ length: 5 }, () => null);
    return [
      ...banner(lesson.title, ["Lesson plan", lesson.kind, lesson.duration].filter(Boolean).join(" · ")),
      ...(lesson.facts.length ? [boxes(facts(lesson.facts)), gap()] : []),
      boxes([
        ...parts.cards.slice(0, 2).map((part) => row(part.color, part.title, points(part.items))),
        row("#2868eb", "Introduction", plain(parts.intro)),
        ...activities.map((step, index) => row(["#2868eb", "#0b7a88", "#6d45d9", "#b85c00", "#15774a"][index % 5], `Activity ${index + 1}${step?.minutes ? ` · ${step.minutes} min` : ""}`,
          step ? [paragraph(step.title, { bold: true, size: 21 }), ...(step.detail ? [paragraph(step.detail, { size: 20 })] : [])] : plain(""))),
        ...parts.cards.slice(2).map((part) => row(part.color, part.title, points(part.items))),
      ]),
      gap(),
      paragraph("Lesson evaluation (Reflection)", { bold: true, size: 24, color: hex(colors.navy) }, { keepNext: true, spacing: { after: 80 } }),
      boxes([parts.evaluation.map((part) => [1 / 3, part.color, [paragraph(part.title, { ...white, size: 19 }, { alignment: AlignmentType.CENTER, keepNext: true })]]), parts.evaluation.map((part) => [1 / 3, "#ffffff", [...points(part.items), paragraph("")]])]),
      gap(),
    ];
  };

  const children = [];
  const numbering = [];
  const { lessons } = document;
  if (lessons.length !== 1) {
    children.push(...banner(document.title, document.subtitle));
    if (document.meta.length) children.push(boxes(facts(document.meta)), gap());
  } else children.push(...lessonTables(lessons[0]));
  document.blocks.forEach((block, blockIndex) => {
    if (lessons.length && block.inLesson) return;
    if (block.type === "heading") children.push(paragraph(block.text, { bold: true, size: 26, color: hex(colors.brand) }, { heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 260, after: 90 } }));
    else if (block.type === "text") {
      if (block.label) children.push(paragraph(block.label, { bold: true }, { keepNext: true, spacing: { after: 20 } }));
      children.push(paragraph(block.text, {}, { spacing: { after: 120 } }));
    } else if (block.type === "list") {
      const reference = `list-${blockIndex}`;
      numbering.push({ reference, levels: [{ level: 0, format: block.ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET, text: block.ordered ? "%1." : "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 300 } } } }] });
      block.items.forEach((item) => children.push(paragraph(item, {}, { numbering: { reference, level: 0 }, spacing: { after: 60 } })));
    } else if (block.type === "images") {
      block.items.forEach((image) => {
        children.push(new Paragraph({ keepNext: Boolean(image.caption), children: [new ImageRun({ type: "jpg", data: image.data, transformation: fitImage(image, 340, 260) })] }));
        if (image.caption) children.push(paragraph(image.caption, { size: 16, color: hex(colors.muted) }, { spacing: { after: 100 } }));
      });
    } else {
      children.push(block.type === "stats" ? table(["Summary", ""], block.items) : table(block.head, block.rows));
      children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
    }
  });
  if (document.footer) children.push(paragraph(document.footer, { size: 16, color: hex(colors.muted) }, { spacing: { before: 200 } }));
  if (lessons.length > 1) lessons.forEach((lesson) => children.push(new Paragraph({ pageBreakBefore: true, children: [] }), ...lessonTables(lesson)));

  const file = new docx.Document({
    title: document.title, creator: "EduPilot", description: document.subtitle,
    numbering: { config: numbering },
    styles: { default: { document: { run: { font: "Calibri", size: 21, color: hex(colors.ink) } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ size: 16, color: hex(colors.muted), children: ["EduPilot Home Schooling · Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES] })] })] }) },
      children,
    }],
  });
  return docx.Packer.toBuffer(file);
}

/* ================= Excel ================= */

const escapeMarkup = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function columnName(index) {
  let name = "";
  for (let at = index + 1; at > 0; at = Math.floor((at - 1) / 26)) name = String.fromCharCode(65 + ((at - 1) % 26)) + name;
  return name;
}

// Cell styles: 0 normal, 1 bold, 2 title, 3 table heading, 4 wrapped text.
function sheetXml(rows, { widths, table = false }) {
  const body = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map(([value, style = 0], index) => {
    if (value === "") return "";
    const at = `${columnName(index)}${rowIndex + 1}`;
    return typeof value === "number"
      ? `<c r="${at}" s="${style}"><v>${value}</v></c>`
      : `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeMarkup(value)}</t></is></c>`;
  }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${
    table ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ""
  }<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData>${
    table ? `<autoFilter ref="A1:${columnName(rows[0].length - 1)}${rows.length}"/>` : ""}</worksheet>`;
}

function renderXlsx(document) {
  const summary = [[[document.title, 2]]];
  if (document.subtitle) summary.push([[document.subtitle]]);
  document.meta.forEach(([label, value]) => summary.push([[label, 1], [value, 4]]));
  const sheets = [];
  const names = new Set(["summary"]);
  let heading = "";
  for (const block of document.blocks) {
    if (block.type === "heading") {
      heading = block.text;
      summary.push([], [[block.text, 1]]);
    } else if (block.type === "text") summary.push(block.label ? [[block.label, 1], [block.text, 4]] : [["" ], [block.text, 4]]);
    else if (block.type === "list") block.items.forEach((item, index) => summary.push([[block.ordered ? index + 1 : "•"], [item, 4]]));
    else if (block.type === "images") block.items.forEach((image) => summary.push([["Photo"], [image.caption || "Photo", 4]]));
    else if (block.type === "stats") block.items.forEach(([label, value]) => summary.push([[label, 1], [/^-?\d{1,12}(\.\d+)?$/.test(value) ? Number(value) : value]]));
    else {
      const base = (heading || "Table").replace(/[\\/?*[\]:']/g, " ").replace(/\s+/g, " ").trim().slice(0, 27) || "Table";
      let name = base;
      for (let copy = 2; names.has(name.toLowerCase()); copy += 1) name = `${base} ${copy}`;
      names.add(name.toLowerCase());
      summary.push([[""], [`See the sheet "${name}" (${block.rows.length} row${block.rows.length === 1 ? "" : "s"})`]]);
      const widths = block.head.map((label, index) => Math.min(60, Math.max(10, ...[label, ...block.rows.slice(0, 500).map((row) => row[index])].map((value) => String(value).length + 3))));
      sheets.push({ name, xml: sheetXml([block.head.map((label) => [label, 3]), ...block.rows.map((row) => row.map((value) => [value, 4]))], { widths, table: true }) });
    }
  }
  if (document.footer) summary.push([], [[document.footer]]);
  sheets.unshift({ name: "Summary", xml: sheetXml(summary, { widths: [30, 80] }) });

  const zip = new JSZip();
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relations = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRelations = "http://schemas.openxmlformats.org/package/2006/relationships";
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  zip.file("[Content_Types].xml", `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", `${xml}<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `${xml}<workbook xmlns="${main}" xmlns:r="${relations}"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeMarkup(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `${xml}<Relationships xmlns="${packageRelations}">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${relations}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${relations}/styles" Target="styles.xml"/></Relationships>`);
  const font = (size, extra = "") => `<font>${extra.includes("b") ? "<b/>" : ""}<sz val="${size}"/>${extra.includes("w") ? '<color rgb="FFFFFFFF"/>' : ""}<name val="Calibri"/></font>`;
  zip.file("xl/styles.xml", `${xml}<styleSheet xmlns="${main}"><fonts count="4">${font(11)}${font(11, "b")}${font(16, "b")}${font(11, "bw")}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${colors.brand.slice(1).toUpperCase()}"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`);
  sheets.forEach((sheet, index) => zip.file(`xl/worksheets/sheet${index + 1}.xml`, sheet.xml));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/* ================= CSV, text and web page ================= */

// A cell starting with = + - or @ would run as a formula in Excel, so it gets a leading quote.
function csvCell(value) {
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t]/.test(value) && !/^[+-]?\d+([.,]\d+)?%?$/.test(value) ? `'${value}` : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function renderCsv(document) {
  const rows = [];
  const primary = document.blocks.filter((block) => block.type === "table" && block.primary);
  if (primary.length) primary.forEach((block, index) => rows.push(...(index ? [[]] : []), block.head, ...block.rows));
  else {
    rows.push([document.title], ...(document.subtitle ? [[document.subtitle]] : []), ...document.meta);
    for (const block of document.blocks) {
      if (block.type === "heading") rows.push([], [block.text]);
      else if (block.type === "text") rows.push(block.label ? [block.label, block.text] : [block.text]);
      else if (block.type === "list") rows.push(...block.items.map((item) => [item]));
      else if (block.type === "stats") rows.push(...block.items);
      else if (block.type === "images") rows.push(...block.items.map((image) => ["Photo", image.caption]));
      else rows.push(block.head, ...block.rows);
    }
    if (document.footer) rows.push([], [document.footer]);
  }
  return Buffer.from(`\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`, "utf8");
}

function renderTxt(document) {
  const lines = [document.title, "=".repeat(Math.min(70, document.title.length))];
  if (document.subtitle) lines.push(document.subtitle);
  lines.push("", ...document.meta.map(([label, value]) => `${label}: ${value}`));
  const indent = (value) => String(value).replace(/\n/g, "\n   ");
  for (const block of document.blocks) {
    if (block.type === "heading") lines.push("", block.text, "-".repeat(Math.min(70, block.text.length)));
    else if (block.type === "text") lines.push(block.label ? `${block.label}: ${block.text}` : block.text);
    else if (block.type === "list") lines.push(...block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${indent(item)}`));
    else if (block.type === "stats") lines.push(...block.items.map(([label, value]) => `${label}: ${value}`));
    else if (block.type === "images") lines.push(...block.items.map((image) => `Photo: ${image.caption || "no caption"}`));
    // One record per paragraph stays readable however long the cells are.
    else block.rows.forEach((row) => lines.push(`- ${row.map((value, index) => (value === "" ? "" : `${block.head[index]}: ${indent(value)}`)).filter(Boolean).join(" | ")}`));
  }
  if (document.footer) lines.push("", document.footer);
  return Buffer.from(`\uFEFF${lines.join("\r\n").replace(/\r?\n/g, "\r\n")}\r\n`, "utf8");
}

function renderHtml(document) {
  const text = (value) => escapeMarkup(value).replace(/\n/g, "<br>");
  const { lessons } = document;
  const bar = (share, tone) => `<i style="width:${Math.min(100, share * 100).toFixed(1)}%;background:${tones[tone] || tones.one}"></i>`;
  const chartRows = (chart) => {
    const row = (label, marks, value) => `<div class="bar"><span dir="auto">${text(label)}</span><b>${marks}</b><strong>${text(value)}</strong></div>`;
    if (chart.kind === "stacked") {
      const sums = chart.data.map((item) => item.values.reduce((sum, value) => sum + value, 0));
      const most = Math.max(...sums, 1);
      return chart.data.map((item, index) => row(item.label, item.values.map((value, part) => (value ? bar(value / most, chart.series[part].tone) : "")).join(""), sums[index])).join("")
        + `<p class="key">${chart.series.map((series) => `<span><i style="background:${tones[series.tone]}"></i>${text(series.name)}</span>`).join("")}</p>`;
    }
    const most = chart.max || (chart.kind === "donut" ? chart.data.reduce((sum, item) => sum + item.value, 0) : Math.max(...chart.data.map((item) => item.value), 1));
    return chart.data.map((item) => row(item.label, item.value ? bar(item.value / most, item.tone || chart.tone) : "", item.display)).join("");
  };
  const lessonHtml = (lesson) => {
    const parts = lessonParts(lesson);
    const points = (items) => (items.length ? `<ul>${items.map((item) => `<li dir="auto">${text(item)}</li>`).join("")}</ul>` : '<p class="blank"></p>');
    const activities = parts.activities.length ? parts.activities : Array.from({ length: 5 }, () => ({ title: "", detail: "" }));
    return `<section class="lesson">${lessons.length > 1 ? `<h2 dir="auto">${text(lesson.title)}</h2>` : ""}<dl class="meta">${lesson.facts.map(([label, value]) => `<div><dt>${text(label)}</dt><dd dir="auto">${text(value) || "–"}</dd></div>`).join("")}</dl>
<div class="plan"><div>${parts.cards.map((part) => `<article style="border-color:${part.color};background:${part.fill}"><h3 style="color:${part.color}">${text(part.title)}</h3>${points(part.items)}</article>`).join("")}</div>
<div><article><h3>Introduction</h3>${parts.intro ? `<p dir="auto">${text(parts.intro)}</p>` : '<p class="blank"></p>'}</article>${activities.map((step, index) => `<article><h3 dir="auto"><b class="number">${String(index + 1).padStart(2, "0")}</b> ${text(step.title || `Activity ${index + 1}`)}${step.minutes ? ` · ${step.minutes} min` : ""}</h3>${step.detail ? `<p dir="auto">${text(step.detail)}</p>` : '<p class="blank"></p>'}</article>`).join("")}</div></div>
<div class="evaluation">${parts.evaluation.map((part) => `<article><h3 style="background:${part.color}">${text(part.title)}</h3>${points(part.items)}</article>`).join("")}</div></section>`;
  };
  const blocks = lessons.length ? document.blocks.filter((block) => !block.inLesson) : document.blocks;
  const body = blocks.map((block) => {
    if (block.type === "week") return "";
    if (block.type === "charts") return `<div class="charts">${block.items.map((chart) => `<figure><figcaption>${text(chart.title)}</figcaption>${chartRows(chart)}${chart.note ? `<small>${text(chart.note)}</small>` : ""}</figure>`).join("")}</div>`;
    if (block.type === "heading") return `<h2 dir="auto">${text(block.text)}</h2>`;
    if (block.type === "text") return `${block.label ? `<h3 dir="auto">${text(block.label)}</h3>` : ""}<p dir="auto">${text(block.text)}</p>`;
    if (block.type === "list") return `<${block.ordered ? "ol" : "ul"}>${block.items.map((item) => `<li dir="auto">${text(item)}</li>`).join("")}</${block.ordered ? "ol" : "ul"}>`;
    if (block.type === "stats") return `<dl class="stats">${block.items.map(([label, value]) => `<div><dd dir="auto">${text(value)}</dd><dt dir="auto">${text(label)}</dt></div>`).join("")}</dl>`;
    if (block.type === "images") return `<div class="photos">${block.items.map((image) => `<figure><img src="data:image/jpeg;base64,${image.data.toString("base64")}" alt="${escapeMarkup(image.caption || "Photo")}"><figcaption dir="auto">${text(image.caption)}</figcaption></figure>`).join("")}</div>`;
    return `<div class="table"><table><thead><tr>${block.head.map((cell) => `<th scope="col" dir="auto">${text(cell)}</th>`).join("")}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td dir="auto">${cell === "" ? "–" : text(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }).join("\n");
  return Buffer.from(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${text(document.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;color:${colors.ink};background:${colors.page};font:16px/1.55 "Segoe UI",system-ui,"Noto Naskh Arabic",sans-serif}
.top{color:#fff;background:linear-gradient(100deg,${colors.navy} 62%,${colors.brand});border-bottom:4px solid ${colors.gold}}.top>div,main{max-width:980px;margin:0 auto;padding:20px}.top>div{display:flex;gap:18px;align-items:center}.top img{width:78px;height:78px;border-radius:50%;background:#fff;padding:2px}
.top p{margin:0;color:#d6e4ff}.top .brand{color:#7fe3de;font-size:13px;font-weight:700}h1{margin:2px 0;font-size:28px;line-height:1.2}h2{margin:26px 0 10px;padding-inline-start:10px;border-inline-start:4px solid ${colors.gold};font-size:20px}h3{margin:12px 0 2px;font-size:16px}p{margin:0 0 10px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 18px;margin:0 0 16px;padding:14px 16px;border:1px solid #f3d391;border-radius:12px;background:#fff9ec}.meta dt{color:${colors.brand};font-size:12px;font-weight:700}.meta dd{margin:0;font-weight:600}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 16px}.stats div{padding:12px;border-radius:12px;color:#fff;background:#2868eb;text-align:center}.stats div:nth-child(5n+2){background:#0b7a88}.stats div:nth-child(5n+3){background:#6d45d9}.stats div:nth-child(5n+4){background:#b85c00}.stats div:nth-child(5n){background:#15774a}.stats dd{margin:0;font-size:23px;font-weight:700}.stats dt{font-size:13px}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px;margin-bottom:16px}.charts figure{padding:14px;border:1px solid ${colors.line};border-radius:12px;background:#fff}.charts figcaption{margin-bottom:8px;color:${colors.ink};font-size:15px;font-weight:700}.bar{display:grid;grid-template-columns:34% 1fr auto;gap:8px;align-items:center;font-size:13px}.bar b{display:flex;gap:2px;height:10px;border-radius:5px;background:${colors.soft};overflow:hidden}.key{display:flex;flex-wrap:wrap;gap:4px 14px;margin:8px 0 0;color:${colors.muted};font-size:12px}.key i{display:inline-block;width:9px;height:9px;margin-inline-end:5px;border-radius:50%}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-bottom:14px}figure{margin:0}figure img{max-width:100%;border-radius:8px}figcaption{color:${colors.muted};font-size:13px}
.plan{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:16px}.plan article{margin-bottom:12px;padding:12px 14px;border:1px solid ${colors.line};border-radius:12px;background:#fff}.plan h3{margin:0 0 4px}.number{display:inline-block;padding:1px 7px;border-radius:5px;color:#fff;background:${colors.brand};font-size:14px}ul{margin:0;padding-inline-start:20px}.blank{height:52px;border-bottom:1px dashed ${colors.rule}}
.evaluation{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:26px}.evaluation article{border:1px solid ${colors.line};border-radius:10px;background:#fff;overflow:hidden}.evaluation h3{margin:0;padding:6px;color:#fff;text-align:center}.evaluation ul,.evaluation p{margin:8px 12px}@media(max-width:640px){.plan,.evaluation{grid-template-columns:1fr}}
.table{overflow-x:auto;margin-bottom:14px}table{width:100%;border-collapse:collapse;background:#fff;font-size:14px}th{background:${colors.navy};color:#fff}tbody tr:nth-child(even){background:#edf3fd}th,td{padding:8px 10px;border:1px solid ${colors.line};text-align:start;vertical-align:top}footer{margin-top:26px;color:${colors.muted};font-size:13px}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<header class="top"><div><img src="data:image/png;base64,${logo.toString("base64")}" alt="EduPilot Home Schooling"><div><p class="brand">EDUPILOT HOME SCHOOLING · ${slogan}</p><h1 dir="auto">${text(document.title)}</h1>${document.subtitle ? `<p dir="auto">${text(document.subtitle)}</p>` : ""}</div></div></header><main>
${document.meta.length && lessons.length !== 1 ? `<dl class="meta">${document.meta.map(([label, value]) => `<div><dt>${text(label)}</dt><dd dir="auto">${text(value)}</dd></div>`).join("")}</dl>` : ""}
${lessons.length === 1 ? lessonHtml(lessons[0]) : ""}${body}
${lessons.length > 1 ? lessons.map(lessonHtml).join("\n") : ""}
${document.footer ? `<footer dir="auto">${text(document.footer)}</footer>` : ""}
</main></body></html>`, "utf8");
}

/* ================= Files and the route ================= */

const renderers = { pdf: renderPdf, docx: renderDocx, xlsx: renderXlsx, csv: renderCsv, html: renderHtml, txt: renderTxt };

function safeFileName(name) {
  return name.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100).trim() || "EduPilot document";
}

async function exportDocument(format, input) {
  if (!Object.hasOwn(formats, format)) throw new ExportError("Choose PDF, Word, Excel, CSV, web page or text.");
  const document = normalizeDocument(input);
  // Word, Excel, CSV and text have the same numbers in their tables.
  if (!["pdf", "html"].includes(format)) document.blocks = document.blocks.filter((block) => !["charts", "week"].includes(block.type));
  return {
    body: await renderers[format](document),
    mimeType: formats[format].mimeType,
    fileName: `${safeFileName(document.fileName)}.${formats[format].extension}`,
  };
}

// Large lists and photo pages take seconds as PDF or Word. They are made in a separate thread,
// so live classes, chat and everyone else's requests keep running meanwhile.
const maxWorkers = 3;
let workers = 0;

function isLarge(format, input) {
  if (!["pdf", "docx"].includes(format) || !Array.isArray(input?.blocks)) return false;
  let size = 0;
  size += (input.lessons?.length || 0) * 100;
  for (const block of input.blocks) {
    if (block?.type === "images") return true;
    size += block?.type === "table" ? (block.rows?.length || 0) * (block.head?.length || 0) : 5;
  }
  return size > 1000;
}

function exportInWorker(format, input) {
  if (workers >= maxWorkers) throw new ExportError("Several large files are being made right now. Try again in a moment.");
  workers += 1;
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { documentExport: { format, input } } });
    const timer = setTimeout(() => {
      reject(new ExportError("This document took too long to make. Try Excel or CSV, or a shorter list."));
      void worker.terminate();
    }, 60000);
    worker.once("message", ({ file, problem }) => (file ? resolve({ ...file, body: Buffer.from(file.body) }) : reject(problem ? new ExportError(problem) : new Error("Document export failed."))));
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timer);
      workers -= 1;
      reject(new Error("Document export stopped early."));
    });
  });
}

if (!isMainThread && workerData?.documentExport) {
  const { format, input } = workerData.documentExport;
  exportDocument(format, input).then(
    (file) => parentPort.postMessage({ file }),
    (error) => {
      if (!(error instanceof ExportError)) console.error("[document-export]", error);
      parentPort.postMessage({ problem: error instanceof ExportError ? error.message : "" });
    },
  );
}

function registerDocumentExportRoutes(app, { authenticate, rateLimit }) {
  app.post("/api/documents/export", authenticate, rateLimit({
    windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false,
    keyGenerator: (req) => `document-export:${req.user.id}`,
    message: { error: "Too many downloads. Try again in a few minutes." },
  }), async (req, res, next) => {
    try {
      const format = String(req.body?.format || "");
      const make = isLarge(format, req.body?.document) ? exportInWorker : exportDocument;
      const file = await make(format, req.body?.document);
      res.attachment(file.fileName);
      res.set({ "Content-Type": file.mimeType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.send(file.body);
    } catch (error) {
      if (error instanceof ExportError) return res.status(400).json({ error: error.message });
      next(error);
    }
  });
}

module.exports = { exportDocument, normalizeDocument, registerDocumentExportRoutes, isRtl };
