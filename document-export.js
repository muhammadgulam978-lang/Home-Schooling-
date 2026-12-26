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
// A table marked primary is the document's data: CSV files then hold only that table.
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const PDFDocument = require("pdfkit");
const docx = require("docx");
const JSZip = require("jszip");

const formats = {
  pdf: { extension: "pdf", mimeType: "application/pdf" },
  docx: { extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xlsx: { extension: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  csv: { extension: "csv", mimeType: "text/csv; charset=utf-8" },
  html: { extension: "html", mimeType: "text/html; charset=utf-8" },
  txt: { extension: "txt", mimeType: "text/plain; charset=utf-8" },
};

const limits = { blocks: 3000, items: 1000, rows: 5000, columns: 20, cells: 100000, images: 40, imageBytes: 400000, text: 20000 };
const colors = { ink: "#153354", muted: "#5b6b82", brand: "#1f5fbf", line: "#d9e5f5", soft: "#eef4fd" };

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

// The largest size that fits the box without stretching the photo.
function fitImage(image, width, height) {
  const scale = Math.min(width / image.width, height / image.height);
  return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
}

function normalizeDocument(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ExportError("There is nothing to export.");
  const title = clean(input.title, 300);
  if (!title) throw new ExportError("The document needs a title.");
  let cells = 0;
  let images = 0;
  const blocks = [];
  for (const block of listOf(input.blocks, limits.blocks, "sections")) {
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
    } else if (block?.type === "table") {
      const head = listOf(block.head, limits.columns, "table columns").map((cell) => clean(cell, 200));
      if (!head.length) throw new ExportError("A table needs column names.");
      const rows = listOf(block.rows, limits.rows, "table rows")
        .map((row) => head.map((_, index) => cellValue(Array.isArray(row) ? row[index] : "")));
      cells += rows.length * head.length;
      if (cells > limits.cells) throw new ExportError("This document is too large to export (table rows).");
      if (rows.length) blocks.push({ type: "table", head, rows, primary: Boolean(block.primary) });
    } else {
      throw new ExportError("The document has a section that can't be exported.");
    }
  }
  return {
    title,
    subtitle: clean(input.subtitle, 300),
    fileName: clean(input.fileName, 120) || title,
    meta: pairs(input.meta, "details"),
    blocks,
    footer: clean(input.footer, 600),
  };
}

/* ================= Text direction (Urdu, Sindhi and Arabic run right to left) ================= */

const arabicScript = "\\u0600-\\u065F\\u066A-\\u06EF\\u06FA-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFC";
const arabicDigits = "\\u0660-\\u0669\\u06F0-\\u06F9";
const hasArabic = new RegExp(`[${arabicScript}]`);
const firstStrong = new RegExp(`[A-Za-z\\u00C0-\\u024F${arabicScript}]`);
const isRtl = (text) => hasArabic.test(String(text).match(firstStrong)?.[0] || "");
const runPattern = new RegExp(`[${arabicScript}]+|[${arabicDigits}]+|[^${arabicScript}${arabicDigits}]+`, "g");
const mirrored = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "«": "»", "»": "«" };

/* ================= PDF ================= */

const fontFile = (family, weight, name) => require.resolve(`@expo-google-fonts/${family}/${weight}/${name}_${weight}.ttf`);
const fontFiles = {
  latin: fontFile("noto-sans", "400Regular", "NotoSans"),
  latinBold: fontFile("noto-sans", "700Bold", "NotoSans"),
  arabic: fontFile("noto-naskh-arabic", "400Regular", "NotoNaskhArabic"),
  arabicBold: fontFile("noto-naskh-arabic", "700Bold", "NotoNaskhArabic"),
};

function pdfWriter(landscape) {
  const doc = new PDFDocument({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: 0, bufferPages: true, autoFirstPage: false, lang: "en" });
  for (const [name, file] of Object.entries(fontFiles)) doc.registerFont(name, file);
  const box = { left: 44, top: 46, bottom: 54 };
  const page = { width: 0, height: 0 };
  let y = 0;

  const addPage = () => {
    doc.addPage();
    page.width = doc.page.width - box.left * 2;
    page.height = doc.page.height - box.top - box.bottom;
    y = box.top;
  };
  const bottom = () => doc.page.height - box.bottom;

  const setFont = (arabic, style) => doc.font(`${arabic ? "arabic" : "latin"}${style.bold ? "Bold" : ""}`).fontSize(style.size);
  const widths = new Map();
  const widthOf = (run, style) => {
    const key = `${style.size}${style.bold ? "b" : ""}${run.arabic ? "a" : ""}|${run.text}`;
    if (!widths.has(key)) {
      setFont(run.arabic, style);
      widths.set(key, doc.widthOfString(run.text));
    }
    return widths.get(key);
  };

  // One word becomes one or more runs, each in a single script.
  function wordRuns(word, rtl) {
    // In right-to-left text, brackets and stops around a number belong to the sentence, not the number.
    const parts = (word.match(runPattern) || []).flatMap((part) => (rtl && !hasArabic.test(part)
      ? part.match(/^[^\p{L}\p{N}]+|[\p{L}\p{N}](?:.*[\p{L}\p{N}%])?|[^\p{L}\p{N}]+$/gu) || [part] : [part]));
    return parts.map((text) => {
      const arabic = hasArabic.test(text) || new RegExp(`[${arabicDigits}]`).test(text);
      const digits = new RegExp(`^[${arabicDigits}]+$`).test(text);
      const neutral = !arabic && !/[\p{L}\p{N}]/u.test(text);
      const run = { arabic, rtl: digits ? false : neutral ? rtl : arabic, text };
      if (neutral && rtl) run.text = [...text].reverse().map((char) => mirrored[char] || char).join("");
      // Extended Arabic digits are laid out right to left by the font engine; numbers read left to right.
      if (digits && /[\u06F0-\u06F9]/.test(text)) run.text = [...text].reverse().join("");
      return run;
    });
  }

  // Emoji and rare symbols are not in the fonts; drop them instead of printing empty boxes.
  const drawable = (value) => String(value).replace(/[→➜➔]/g, "›")
    .replace(/[\u200D\uFE0F]|\p{Extended_Pictographic}/gu, (char) => (/[©®™]/.test(char) ? char : ""));

  // Splits text into lines that fit the width. Long words (links) are cut to fit.
  function layout(text, width, style) {
    const lines = [];
    const space = widthOf({ text: " " }, style);
    for (const paragraph of drawable(text).split("\n")) {
      const rtl = isRtl(paragraph);
      let line = { rtl, width: 0, runs: [] };
      const flush = () => { lines.push(line); line = { rtl, width: 0, runs: [] }; };
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const runs = wordRuns(word, rtl);
        const wordWidth = runs.reduce((sum, run) => sum + widthOf(run, style), 0);
        if (line.runs.length && line.width + space + wordWidth > width) flush();
        if (wordWidth > width) {
          for (const run of runs) {
            let part = "";
            for (const char of run.text) {
              if (part && line.width + widthOf({ ...run, text: part + char }, style) > width) {
                line.runs.push({ ...run, text: part, gap: 0 });
                line.width += widthOf({ ...run, text: part }, style);
                flush();
                part = "";
              }
              part += char;
            }
            line.runs.push({ ...run, text: part, gap: 0 });
            line.width += widthOf({ ...run, text: part }, style);
          }
          continue;
        }
        runs.forEach((run, index) => line.runs.push({ ...run, gap: index === 0 && line.runs.length ? space : 0 }));
        line.width += wordWidth + (line.width ? space : 0);
      }
      flush();
    }
    return lines;
  }

  const lineHeight = (style) => style.size * 1.5;

  function drawLine(line, x, top, width, style) {
    // Runs against the line's own direction keep their order as a group.
    const groups = [];
    for (const run of line.runs) {
      const last = groups.at(-1);
      if (last && last.rtl === run.rtl) last.runs.push(run);
      else groups.push({ rtl: run.rtl, runs: [run] });
    }
    doc.fillColor(style.color || colors.ink);
    const baseline = top + style.size * 1.1;
    let cursor = line.rtl ? x + width : x;
    const put = (run, at) => {
      setFont(run.arabic, style);
      doc.text(run.text, at, baseline, { lineBreak: false, baseline: "alphabetic" });
    };
    for (const group of groups) {
      const total = group.runs.reduce((sum, run) => sum + widthOf(run, style) + run.gap, 0);
      const lead = group.runs[0].gap;
      let at = line.rtl ? cursor - total : cursor + lead;
      const inner = total - lead;
      if (group.rtl) {
        let right = at + inner;
        group.runs.forEach((run, index) => {
          right -= widthOf(run, style) + (index ? run.gap : 0);
          put(run, right);
        });
      } else {
        group.runs.forEach((run, index) => {
          if (index) at += run.gap;
          put(run, at);
          at += widthOf(run, style);
        });
      }
      cursor = line.rtl ? cursor - total : cursor + total;
    }
  }

  function text(value, style, { x = box.left, width = page.width, after = 4 } = {}) {
    for (const line of layout(value, width, style)) {
      if (y + lineHeight(style) > bottom()) addPage();
      drawLine(line, x, y, width, style);
      y += lineHeight(style);
    }
    y += after;
  }

  return {
    doc, box, page, addPage, bottom, layout, drawLine, lineHeight, text,
    get y() { return y; },
    set y(value) { y = value; },
    room(height) { if (y + height > bottom()) addPage(); },
  };
}

function columnWidths(pdf, block, style, total) {
  const pad = 12;
  const sample = block.rows.length > 300 ? block.rows.filter((_, index) => index % Math.ceil(block.rows.length / 300) === 0) : block.rows;
  const textWidth = (value, bold) => Math.max(...pdf.layout(String(value).slice(0, 200), 100000, { ...style, bold }).map((line) => line.width));
  const wanted = block.head.map((head, index) => Math.max(textWidth(head, true), ...sample.map((row) => textWidth(row[index], false))) + pad);
  const least = block.head.map((head, index) => {
    const words = [head, ...sample.map((row) => row[index])].flatMap((value) => String(value).slice(0, 200).split(/\s+/)).filter(Boolean);
    const longest = words.reduce((best, word) => (word.length > best.length ? word : best), "");
    return Math.min(wanted[index], Math.min(textWidth(longest, true) + pad, total / 4));
  });
  const sum = (list) => list.reduce((all, value) => all + value, 0);
  if (sum(wanted) <= total) return wanted.map((value) => value + ((total - sum(wanted)) * value) / sum(wanted));
  if (sum(least) >= total) return least.map((value) => (value * total) / sum(least));
  // Narrow columns keep the width they want; the wide ones share what is left.
  const widths = [];
  let left = total;
  wanted.map((_, index) => index).sort((a, b) => wanted[a] - wanted[b]).forEach((index, position) => {
    widths[index] = Math.min(wanted[index], Math.max(least[index], left / (wanted.length - position)));
    left -= widths[index];
  });
  return widths.map((value) => (value * total) / sum(widths));
}

function pdfTable(pdf, block) {
  const { doc, box } = pdf;
  const style = { size: block.head.length > 7 ? 7.5 : 9 };
  const height = pdf.lineHeight(style);
  const widths = columnWidths(pdf, block, style, pdf.page.width);
  const starts = widths.map((_, index) => box.left + widths.slice(0, index).reduce((sum, value) => sum + value, 0));
  const total = widths.reduce((sum, value) => sum + value, 0);
  const cellLines = (row, bold) => row.map((cell, index) => pdf.layout(cell === "" ? "–" : cell, widths[index] - 11, { ...style, bold }));
  const head = cellLines(block.head, true);
  const headHeight = Math.max(...head.map((lines) => lines.length)) * height + 9;

  const drawHead = () => {
    doc.rect(box.left, pdf.y, total, headHeight).fill(colors.brand);
    head.forEach((lines, index) => lines.forEach((line, at) => pdf.drawLine(line, starts[index] + 6, pdf.y + 4.5 + at * height, widths[index] - 11, { ...style, bold: true, color: "#ffffff" })));
    pdf.y += headHeight;
  };
  pdf.room(headHeight + height * 2 + 9);
  drawHead();
  block.rows.forEach((row, rowIndex) => {
    let lines = cellLines(row, false);
    // A row moves to the next page whole; only rows taller than a page are split.
    while (lines.some((cell) => cell.length)) {
      const needed = Math.max(...lines.map((cell) => cell.length));
      let fits = Math.floor((pdf.bottom() - pdf.y - 9) / height);
      const wholePage = Math.floor((pdf.page.height - headHeight - 9) / height);
      if (fits < needed && (needed <= wholePage || fits < 1)) {
        pdf.addPage();
        drawHead();
        fits = wholePage;
      }
      const count = Math.min(needed, fits);
      const rowHeight = count * height + 9;
      if (rowIndex % 2) doc.rect(box.left, pdf.y, total, rowHeight).fill("#f6f9fe");
      lines.forEach((cell, index) => cell.slice(0, count).forEach((line, at) => pdf.drawLine(line, starts[index] + 6, pdf.y + 4.5 + at * height, widths[index] - 11, style)));
      doc.moveTo(box.left, pdf.y + rowHeight).lineTo(box.left + total, pdf.y + rowHeight).lineWidth(0.6).strokeColor(colors.line).stroke();
      pdf.y += rowHeight;
      lines = lines.map((cell) => cell.slice(count));
    }
  });
  pdf.y += 10;
}

function pdfStats(pdf, items) {
  const { doc, box, page } = pdf;
  const perRow = Math.min(items.length, page.width > 600 ? 6 : 4);
  const gap = 8;
  const width = (page.width - gap * (perRow - 1)) / perRow;
  for (let start = 0; start < items.length; start += perRow) {
    const cells = items.slice(start, start + perRow).map(([label, value]) => ({
      value: pdf.layout(value, width - 18, { size: 14, bold: true }),
      label: pdf.layout(label, width - 18, { size: 8 }),
    }));
    const height = Math.max(...cells.map((cell) => cell.value.length * 21 + cell.label.length * 12)) + 14;
    pdf.room(height + gap);
    cells.forEach((cell, index) => {
      const x = box.left + index * (width + gap);
      doc.roundedRect(x, pdf.y, width, height, 6).fill(colors.soft);
      cell.value.forEach((line, at) => pdf.drawLine(line, x + 9, pdf.y + 6 + at * 21, width - 18, { size: 14, bold: true, color: colors.brand }));
      cell.label.forEach((line, at) => pdf.drawLine(line, x + 9, pdf.y + 7 + cell.value.length * 21 + at * 12, width - 18, { size: 8, color: colors.muted }));
    });
    pdf.y += height + gap;
  }
  pdf.y += 4;
}

function pdfImages(pdf, items) {
  const { doc, box, page } = pdf;
  const gap = 12;
  const width = (page.width - gap * 2) / 3;
  const style = { size: 8, color: colors.muted };
  for (let start = 0; start < items.length; start += 3) {
    const row = items.slice(start, start + 3).map((image) => ({ image, size: fitImage(image, width, 170), lines: image.caption ? pdf.layout(image.caption, width, style).slice(0, 3) : [] }));
    const height = Math.max(...row.map((cell) => cell.size.height + cell.lines.length * 12)) + 10;
    pdf.room(height);
    row.forEach(({ image, size, lines }, index) => {
      const x = box.left + index * (width + gap);
      try {
        doc.image(image.data, x, pdf.y, size);
      } catch {
        return; // A damaged photo is skipped; the rest of the document still downloads.
      }
      lines.forEach((line, at) => pdf.drawLine(line, x, pdf.y + size.height + 2 + at * 12, width, style));
    });
    pdf.y += height;
  }
  pdf.y += 4;
}

function renderPdf(document) {
  const landscape = document.blocks.some((block) => block.type === "table" && block.head.length > 7);
  const pdf = pdfWriter(landscape);
  const { doc, box } = pdf;
  doc.info.Title = document.title;
  doc.info.Creator = "EduPilot";
  const done = new Promise((resolve, reject) => {
    const parts = [];
    doc.on("data", (part) => parts.push(part));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
  });

  pdf.addPage();
  doc.rect(0, 0, doc.page.width, 8).fill(colors.brand);
  if (document.subtitle) pdf.text(document.subtitle, { size: 9, bold: true, color: colors.brand }, { after: 2 });
  pdf.text(document.title, { size: 19, bold: true }, { after: 6 });
  for (const [label, value] of document.meta) {
    const style = { size: 9.5 };
    const lines = pdf.layout(value, pdf.page.width - 120, style);
    pdf.room(pdf.lineHeight(style));
    pdf.drawLine(pdf.layout(label, 112, { ...style, bold: true })[0], box.left, pdf.y, 112, { ...style, bold: true, color: colors.muted });
    for (const line of lines) {
      pdf.room(pdf.lineHeight(style));
      pdf.drawLine(line, box.left + 120, pdf.y, pdf.page.width - 120, style);
      pdf.y += pdf.lineHeight(style);
    }
  }
  doc.moveTo(box.left, pdf.y + 6).lineTo(box.left + pdf.page.width, pdf.y + 6).lineWidth(0.8).strokeColor(colors.line).stroke();
  pdf.y += 16;

  document.blocks.forEach((block) => {
    if (block.type === "heading") {
      pdf.room(70);
      pdf.y += 4;
      pdf.text(block.text, { size: 12.5, bold: true, color: colors.brand }, { after: 3 });
    } else if (block.type === "text") {
      if (block.label) {
        pdf.room(34);
        pdf.text(block.label, { size: 10, bold: true }, { after: 0 });
      }
      pdf.text(block.text, { size: 10 }, { after: 7 });
    } else if (block.type === "list") {
      block.items.forEach((item, index) => {
        const style = { size: 10 };
        pdf.room(pdf.lineHeight(style));
        const mark = block.ordered ? `${index + 1}.` : "•";
        const rtl = isRtl(item);
        pdf.drawLine(pdf.layout(mark, 22, style)[0], rtl ? box.left + pdf.page.width - 14 : box.left + 4, pdf.y, 22, { ...style, bold: block.ordered, color: colors.brand });
        pdf.text(item, style, { x: rtl ? box.left : box.left + 24, width: pdf.page.width - 24, after: 3 });
      });
      pdf.y += 6;
    } else if (block.type === "stats") pdfStats(pdf, block.items);
    else if (block.type === "images") pdfImages(pdf, block.items);
    else pdfTable(pdf, block);
  });
  if (document.footer) {
    pdf.y += 6;
    pdf.text(document.footer, { size: 8, color: colors.muted });
  }

  const { count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(index);
    const style = { size: 8, color: colors.muted };
    const at = doc.page.height - 34;
    const label = pdf.layout(`Page ${index + 1} of ${count}`, 200, style)[0];
    pdf.drawLine(pdf.layout("EduPilot", 200, style)[0], box.left, at, 200, style);
    pdf.drawLine(label, box.left + pdf.page.width - label.width, at, label.width + 1, style);
  }
  doc.end();
  return done;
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
      shading: heading ? { type: ShadingType.CLEAR, color: "auto", fill: hex(colors.brand) } : undefined,
      children: [paragraph(value === "" ? "–" : value, { size, bold: heading, color: heading ? "FFFFFF" : undefined })],
    });
    return new Table({
      width: { size: contentWidth, type: WidthType.DXA }, columnWidths: widths,
      rows: [new TableRow({ tableHeader: true, children: head.map((label, index) => cell(label, index, true)) }),
        ...rows.map((row) => new TableRow({ cantSplit: true, children: row.map((value, index) => cell(value, index, false)) }))],
    });
  };

  const children = [];
  const numbering = [];
  if (document.subtitle) children.push(paragraph(document.subtitle, { bold: true, size: 18, color: hex(colors.brand) }, { spacing: { after: 40 } }));
  children.push(paragraph(document.title, { bold: true, size: 38, color: hex(colors.ink) }, { heading: HeadingLevel.TITLE, spacing: { after: 120 } }));
  for (const [label, value] of document.meta) {
    children.push(new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: `${label}: `, bold: true, color: hex(colors.muted) }), new TextRun({ text: value, rightToLeft: isRtl(value) })] }));
  }
  document.blocks.forEach((block, blockIndex) => {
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

  const file = new docx.Document({
    title: document.title, creator: "EduPilot", description: document.subtitle,
    numbering: { config: numbering },
    styles: { default: { document: { run: { font: "Calibri", size: 21, color: hex(colors.ink) } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ size: 16, color: hex(colors.muted), children: ["EduPilot · Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES] })] })] }) },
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
  const body = document.blocks.map((block) => {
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
body{max-width:920px;margin:0 auto;padding:28px 20px;color:${colors.ink};background:#fff;font:16px/1.55 "Segoe UI",system-ui,"Noto Naskh Arabic",sans-serif}
h1{margin:0 0 10px;font-size:28px}h2{margin:26px 0 8px;color:${colors.brand};font-size:19px}h3{margin:12px 0 2px;font-size:16px}p{margin:0 0 10px}
.kicker{margin:0;color:${colors.brand};font-weight:700}.meta{display:grid;grid-template-columns:max-content 1fr;gap:2px 16px;margin:0 0 16px;padding-bottom:14px;border-bottom:1px solid ${colors.line}}.meta dt{color:${colors.muted};font-weight:600}.meta dd{margin:0}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:0 0 14px}.stats div{padding:12px;border-radius:10px;background:${colors.soft}}.stats dd{margin:0;color:${colors.brand};font-size:21px;font-weight:700}.stats dt{color:${colors.muted};font-size:13px}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-bottom:14px}figure{margin:0}figure img{max-width:100%;border-radius:8px}figcaption{color:${colors.muted};font-size:13px}
.table{overflow-x:auto;margin-bottom:14px}table{width:100%;border-collapse:collapse;font-size:14px}th{background:${colors.brand};color:#fff}th,td{padding:8px 10px;border:1px solid ${colors.line};text-align:start;vertical-align:top}footer{margin-top:26px;color:${colors.muted};font-size:13px}
</style></head><body>
${document.subtitle ? `<p class="kicker" dir="auto">${text(document.subtitle)}</p>` : ""}<h1 dir="auto">${text(document.title)}</h1>
${document.meta.length ? `<dl class="meta">${document.meta.map(([label, value]) => `<dt>${text(label)}</dt><dd dir="auto">${text(value)}</dd>`).join("")}</dl>` : ""}
${body}
${document.footer ? `<footer dir="auto">${text(document.footer)}</footer>` : ""}
</body></html>`, "utf8");
}

/* ================= Files and the route ================= */

const renderers = { pdf: renderPdf, docx: renderDocx, xlsx: renderXlsx, csv: renderCsv, html: renderHtml, txt: renderTxt };

function safeFileName(name) {
  return name.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100).trim() || "EduPilot document";
}

async function exportDocument(format, input) {
  if (!Object.hasOwn(formats, format)) throw new ExportError("Choose PDF, Word, Excel, CSV, web page or text.");
  const document = normalizeDocument(input);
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
