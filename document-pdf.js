"use strict";

// The look of EduPilot's PDF files (used by document-export.js).
//  - Reports: branded cover band, coloured number tiles, chart cards, tables with status labels.
//  - Lesson plans: one-page lesson template; empty parts get ruled lines to write on.
// Chart colours were checked for colour-blind readers; every chart also prints its labels and values.
const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");

const colors = {
  ink: "#102b4c", muted: "#55677f", brand: "#2868eb", navy: "#0e2a4d", teal: "#12a5a0", gold: "#f5a524",
  line: "#d5e0f0", soft: "#eaf1ff", page: "#f5f8fe", rule: "#9fb2cc",
};
// Dark enough for white text.
const accents = ["#2868eb", "#0b7a88", "#6d45d9", "#b85c00", "#15774a", "#0e2a4d"];
// Marks in charts, by what they mean.
const tones = { good: "#1a9b5b", info: "#2868eb", warn: "#d98200", bad: "#c93c4e", neutral: "#a3b1c4", one: "#2868eb", two: "#12a5a0", three: "#e08a00", four: "#7c4fe0" };
const chips = {
  good: ["#e0f5e8", "#12663a"], info: ["#e4edff", "#1d4fb8"], warn: ["#fff0d6", "#824c00"], bad: ["#fde6e9", "#a02335"], violet: ["#eee8ff", "#5631b8"], neutral: ["#e9eef5", "#43546b"],
};
const chipWords = {
  good: ["achieved", "met", "present", "excellent", "taught", "done", "checked", "above class level", "teacher reviewed", "reviewed", "went well"],
  info: ["scheduled", "in progress", "good", "at class level", "handed in", "upcoming", "live now"],
  warn: ["partly", "needs rescheduling", "needs more work", "below class level", "skipped", "not handed in", "try again", "provisional"],
  bad: ["absent", "not yet", "cancelled"],
  violet: ["excused", "sample"],
  neutral: ["not started", "not marked", "draft", "self-reported", "didn't take place", "starting check"],
};
const chipTone = new Map(Object.entries(chipWords).flatMap(([tone, words]) => words.map((word) => [word, tone])));
const chipColumns = new Set(["status", "result", "attendance", "rating", "level now", "first level", "checked by"]);

const slogan = "Learn Smart. Grow Confident.";
const logoFile = path.join(__dirname, "assets", "edupilot-logo-round.png");
const logo = fs.readFileSync(logoFile);

/* ================= Text direction (Urdu, Sindhi and Arabic run right to left) ================= */

const arabicScript = "\\u0600-\\u065F\\u066A-\\u06EF\\u06FA-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFC";
const arabicDigits = "\\u0660-\\u0669\\u06F0-\\u06F9";
const hasArabic = new RegExp(`[${arabicScript}]`);
const firstStrong = new RegExp(`[A-Za-z\\u00C0-\\u024F${arabicScript}]`);
const isRtl = (text) => hasArabic.test(String(text).match(firstStrong)?.[0] || "");
const runPattern = new RegExp(`[${arabicScript}]+|[${arabicDigits}]+|[^${arabicScript}${arabicDigits}]+`, "g");
const mirrored = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "«": "»", "»": "«" };

// The largest size that fits the box without stretching the photo.
function fitImage(image, width, height) {
  const scale = Math.min(width / image.width, height / image.height);
  return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
}

/* ================= Icons (the app's own, 24 × 24) ================= */

const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const icons = {
  target: `${circle(12, 12, 9)}${circle(12, 12, 5)}${circle(12, 12, 1)}`,
  book: "M3 5.5A3.5 3.5 0 0 1 6.5 2H20v17H6.5A3.5 3.5 0 0 0 3 22zM3 5.5v13A3.5 3.5 0 0 1 6.5 15H20M12 3v12",
  house: "M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z",
  check: "M5 6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM9 12.5l2 2 4-4",
  present: "M3 5h18v11H3zM12 16v5M8 21h8M8 12l3-3 2 2 3-4",
  message: "M4 4h16v12H10l-5 5v-5H4z",
  steps: "M3 3h6v6H3zM15 15h6v6h-6zM9 6h3a3 3 0 0 1 3 3v6",
  help: `${circle(12, 12, 9)}M9.6 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1.1-1.8 1.4-1.8 3M12 17.5v.1`,
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.2 1.1 2.2h5c0-1 .4-1.7 1.1-2.2A6 6 0 0 0 12 3z",
  pencil: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4",
};

/* ================= Page writer ================= */

const fontFile = (family, weight, name) => require.resolve(`@expo-google-fonts/${family}/${weight}/${name}_${weight}.ttf`);
const fontFiles = {
  latin: fontFile("noto-sans", "400Regular", "NotoSans"),
  latinBold: fontFile("noto-sans", "700Bold", "NotoSans"),
  arabic: fontFile("noto-naskh-arabic", "400Regular", "NotoNaskhArabic"),
  arabicBold: fontFile("noto-naskh-arabic", "700Bold", "NotoNaskhArabic"),
};

function pdfWriter(title) {
  const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, autoFirstPage: false, lang: "en" });
  for (const [name, file] of Object.entries(fontFiles)) doc.registerFont(name, file);
  const box = { left: 36, top: 50, bottom: 40 };
  const page = { width: 0, height: 0 };
  let y = 0;

  let sideways = false;
  // A new page keeps the direction of the one before. Every page gets its colour and top band.
  const addPage = ({ landscape = sideways, cover = false, lesson = false, title: pageTitle = title } = {}) => {
    sideways = landscape;
    doc.addPage({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: 0 });
    page.width = doc.page.width - box.left * 2;
    page.height = doc.page.height - box.top - box.bottom;
    doc.rect(0, 0, doc.page.width, doc.page.height).fill(lesson ? "#ffffff" : colors.page);
    y = box.top;
    if (!cover && !lesson) slimBand(writer, pageTitle);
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

  // Writes at a fixed place: at most `max` lines, shortened with … when the text is longer.
  function put(value, x, top, width, style, { max = Infinity, align = "" } = {}) {
    let lines = layout(value, width, style);
    if (lines.length > max) {
      let kept = String(value).replace(/\s+/g, " ").slice(0, 400);
      do {
        kept = kept.slice(0, kept.length > 60 ? -8 : -1).trimEnd();
        lines = layout(`${kept}…`, width, style);
      } while (lines.length > max && kept);
    }
    lines.forEach((line, index) => {
      const at = top + index * lineHeight(style);
      if (align === "center") drawLine(line, x + (width - line.width) / 2, at, line.width, style);
      else if (align === "right") drawLine(line, x + width - line.width, at, line.width, style);
      else drawLine(line, x, at, width, style);
    });
  }

  const writer = {
    doc, box, page, addPage, bottom, layout, drawLine, lineHeight, text, put,
    get y() { return y; },
    set y(value) { y = value; },
    room(height) { if (y + height > bottom()) addPage(); },
  };
  return writer;
}

/* ================= Page furniture ================= */

function drawLogo(doc, x, y, size) {
  doc.circle(x + size / 2, y + size / 2, size / 2 + 1.5).fill("#ffffff");
  // By its path: PDFKit then stores the picture once per file, not once per page.
  doc.image(logoFile, x, y, { width: size, height: size });
}

// First page of a report: name, slogan, title and what it covers.
function coverBand(pdf, document) {
  const { doc, box } = pdf;
  const width = doc.page.width;
  const titleStyle = { size: 19, bold: true, color: "#ffffff" };
  const textWidth = width - 130 - 90;
  const title = pdf.layout(document.title, textWidth, titleStyle).slice(0, 3);
  const height = Math.max(104, 48 + title.length * 26 + (document.subtitle ? 16 : 0));
  doc.rect(0, 0, width, height).fill(colors.navy);
  doc.save().rect(0, 0, width, height).clip();
  doc.polygon([width - 118, 0], [width, 0], [width, height], [width - 66, height]).fill(colors.brand);
  doc.polygon([width - 136, 0], [width - 118, 0], [width - 66, height], [width - 84, height]).fill(colors.gold);
  doc.polygon([width - 40, 0], [width, 0], [width, height * 0.75]).fill(colors.teal);
  doc.restore();
  doc.rect(0, height, width, 3).fill(colors.teal);
  drawLogo(doc, box.left - 6, (height - 70) / 2, 70);
  let at = (height - (14 + title.length * 26 + (document.subtitle ? 16 : 0))) / 2;
  pdf.put(`EDUPILOT HOME SCHOOLING  ·  ${slogan}`, 124, at, textWidth, { size: 7.5, bold: true, color: "#7fe3de" }, { max: 1 });
  at += 13;
  for (const line of title) {
    pdf.drawLine(line, 124, at, line.rtl ? line.width : textWidth, titleStyle);
    at += 26;
  }
  if (document.subtitle) pdf.put(document.subtitle, 124, at, textWidth, { size: 9.5, color: "#d6e4ff" }, { max: 1 });
  pdf.y = height + 18;
}

function slimBand(pdf, title) {
  const { doc, box } = pdf;
  doc.rect(0, 0, doc.page.width, 32).fill(colors.navy);
  doc.rect(0, 32, doc.page.width, 2.5).fill(colors.gold);
  drawLogo(doc, box.left, 4, 24);
  pdf.put("EDUPILOT HOME SCHOOLING", box.left + 34, 10, 180, { size: 8, bold: true, color: "#ffffff" }, { max: 1 });
  pdf.put(title, box.left + 220, 10, pdf.page.width - 220, { size: 8, color: "#d6e4ff" }, { max: 1, align: "right" });
}

function footerBand(pdf, index, count) {
  const { doc, box } = pdf;
  const { width, height } = doc.page;
  const top = height - 26;
  doc.rect(0, top, width, 26).fill(colors.navy);
  doc.polygon([width - 96, top], [width - 44, top], [width - 34, height], [width - 86, height]).fill(colors.gold);
  doc.rect(0, top - 2, width, 2).fill(colors.teal);
  pdf.put("EDUPILOT HOME SCHOOLING", box.left, top + 7, 170, { size: 7.5, bold: true, color: "#ffffff" }, { max: 1 });
  pdf.put(slogan, width / 2 - 100, top + 7, 200, { size: 7.5, color: "#d6e4ff" }, { max: 1, align: "center" });
  pdf.put(`${index + 1} / ${count}`, width - 95, top + 6.5, 60, { size: 8.5, bold: true, color: colors.navy }, { max: 1, align: "center" });
}

function card(doc, x, y, width, height, { fill = "#ffffff", border = colors.line, radius = 8 } = {}) {
  doc.roundedRect(x, y, width, height, radius).lineWidth(0.8).fillAndStroke(fill, border);
}

function metaCard(pdf, meta) {
  if (!meta.length) return;
  const { doc, box, page } = pdf;
  const perRow = Math.min(meta.length, page.width > 600 ? 5 : 3);
  const width = page.width / perRow;
  const value = { size: 9.5, bold: true };
  const rows = [];
  for (let start = 0; start < meta.length; start += perRow) {
    const cells = meta.slice(start, start + perRow).map(([label, text]) => [label, pdf.layout(text, width - 24, value)]);
    rows.push({ cells, height: Math.max(...cells.map(([, lines]) => lines.length)) * 14.25 + 18 });
  }
  const height = rows.reduce((sum, row) => sum + row.height, 0) + 10;
  if (height > page.height / 2) {
    meta.forEach(([label, text]) => pdf.text(`${label}: ${text}`, { size: 9.5 }));
    return;
  }
  card(doc, box.left, pdf.y, page.width, height);
  let top = pdf.y + 7;
  for (const row of rows) {
    row.cells.forEach(([label, lines], index) => {
      const x = box.left + index * width + 13;
      doc.rect(x - 6, top + 3, 2, row.height - 9).fill(accents[index % accents.length]);
      pdf.put(label.toUpperCase(), x, top, width - 24, { size: 7, bold: true, color: colors.muted }, { max: 1 });
      lines.forEach((line, at) => pdf.drawLine(line, x, top + 11 + at * 14.25, width - 24, value));
    });
    top += row.height;
  }
  pdf.y += height + 12;
}

/* ================= Report blocks ================= */

function heading(pdf, text) {
  const { doc, box, page } = pdf;
  pdf.room(80);
  pdf.y += 4;
  const style = { size: 12.5, bold: true };
  const lines = pdf.layout(text, page.width - 14, style);
  doc.roundedRect(box.left, pdf.y + 1.5, 4, lines.length * 18.75 - 3, 2).fill(colors.gold);
  lines.forEach((line, index) => pdf.drawLine(line, box.left + 12, pdf.y + index * 18.75, page.width - 14, style));
  const last = lines.at(-1);
  const from = box.left + 22 + last.width;
  const at = pdf.y + (lines.length - 0.5) * 18.75;
  if (!last.rtl && from < box.left + page.width - 20) doc.moveTo(from, at).lineTo(box.left + page.width, at).lineWidth(0.8).strokeColor(colors.line).stroke();
  pdf.y += lines.length * 18.75 + 6;
}

function stats(pdf, items) {
  const { doc, box, page } = pdf;
  const most = page.width > 600 ? 6 : 4;
  // Rows of even length: 6 tiles become 3 + 3, not 4 + 2.
  const perRow = items.length <= most ? items.length : Math.ceil(items.length / Math.ceil(items.length / most));
  const gap = 9;
  const width = (page.width - gap * (perRow - 1)) / perRow;
  const big = { size: 17, bold: true, color: "#ffffff" };
  const small = { size: 8, bold: true, color: "#ffffff" };
  for (let start = 0; start < items.length; start += perRow) {
    const cells = items.slice(start, start + perRow).map(([label, value]) => ({ value: pdf.layout(value, width - 18, big), label: pdf.layout(label, width - 18, small) }));
    const height = Math.max(...cells.map((cell) => cell.value.length * 24 + cell.label.length * 12)) + 16;
    pdf.room(height + gap);
    cells.forEach((cell, index) => {
      const x = box.left + index * (width + gap);
      doc.roundedRect(x, pdf.y, width, height, 8).fill(accents[(start + index) % 5]);
      doc.save().roundedRect(x, pdf.y, width, height, 8).clip().circle(x + width - 6, pdf.y + 4, 26).fillOpacity(0.13).fill("#ffffff").restore();
      const center = (line, top, style) => pdf.drawLine(line, x + (width - line.width) / 2, top, line.width, style);
      cell.label.forEach((line, at) => center(line, pdf.y + 8 + at * 12, small));
      cell.value.forEach((line, at) => center(line, pdf.y + 8 + cell.label.length * 12 + at * 24, big));
    });
    pdf.y += height + gap;
  }
  pdf.y += 5;
}

/* ---------- charts ---------- */

const total = (list) => list.reduce((sum, value) => sum + value, 0);
const number = (value) => String(Math.round(value * 10) / 10);

function legend(pdf, entries, x, y, width) {
  const style = { size: 7.5, color: colors.muted };
  let at = x;
  let top = y;
  for (const [name, color] of entries) {
    const line = pdf.layout(name, width - 14, style)[0];
    if (at > x && at + line.width + 14 > x + width) { at = x; top += 12; }
    pdf.doc.circle(at + 4, top + 6, 3).fill(color);
    pdf.drawLine(line, at + 10, top, line.width, style);
    at += line.width + 22;
  }
  return top + 12 - y;
}

// Each kind says how tall it is, then draws itself.
const charts = {
  bars: {
    height: (chart) => chart.data.length * 21 + 2,
    draw(pdf, chart, x, y, width) {
      const most = chart.max || Math.max(...chart.data.map((row) => row.value), 1);
      const labelWidth = width * 0.34;
      const valueWidth = Math.min(width * 0.24, 6 + Math.max(...chart.data.map((row) => pdf.layout(row.display, 500, { size: 8, bold: true })[0].width)));
      const track = width - labelWidth - valueWidth - 8;
      chart.data.forEach((row, index) => {
        const top = y + index * 21;
        pdf.put(row.label, x, top + 1, labelWidth, { size: 8 }, { max: 1 });
        pdf.doc.roundedRect(x + labelWidth + 4, top + 3, track, 9, 4).fill(colors.soft);
        const length = Math.min(1, row.value / most) * track;
        if (length > 0) pdf.doc.roundedRect(x + labelWidth + 4, top + 3, Math.max(4, length), 9, Math.min(4, Math.max(4, length) / 2)).fill(tones[row.tone] || tones[chart.tone] || tones.one);
        pdf.put(row.display, x + width - valueWidth, top + 1, valueWidth, { size: 8, bold: true }, { max: 1, align: "right" });
      });
    },
  },
  stacked: {
    height: (chart) => chart.data.length * 21 + 26,
    draw(pdf, chart, x, y, width) {
      const most = Math.max(...chart.data.map((row) => total(row.values)), 1);
      const labelWidth = width * 0.34;
      const track = width - labelWidth - 30;
      chart.data.forEach((row, index) => {
        const top = y + index * 21;
        pdf.put(row.label, x, top + 1, labelWidth, { size: 8 }, { max: 1 });
        let at = x + labelWidth + 4;
        row.values.forEach((value, part) => {
          const length = (value / most) * track;
          if (length > 0) pdf.doc.rect(at, top + 2, Math.max(1, length - 1.5), 11).fill(tones[chart.series[part].tone]);
          at += length;
        });
        pdf.put(number(total(row.values)), x + width - 24, top + 1, 24, { size: 8, bold: true }, { max: 1, align: "right" });
      });
      legend(pdf, chart.series.map((series) => [series.name, tones[series.tone]]), x, y + chart.data.length * 21 + 4, width);
    },
  },
  donut: {
    height: (chart) => Math.max(96, chart.data.length * 17 + 6),
    draw(pdf, chart, x, y, width, height) {
      const { doc } = pdf;
      const sum = total(chart.data.map((row) => row.value));
      const radius = 44;
      const [cx, cy] = [x + radius + 2, y + height / 2];
      const shown = chart.data.filter((row) => row.value > 0);
      let angle = -Math.PI / 2;
      const point = (r, a) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
      if (shown.length === 1) doc.circle(cx, cy, radius).fill(tones[shown[0].tone]);
      else {
        for (const row of shown) {
          const next = angle + (row.value / sum) * Math.PI * 2;
          const large = next - angle > Math.PI ? 1 : 0;
          doc.path(`M${cx} ${cy}L${point(radius, angle)}A${radius} ${radius} 0 ${large} 1 ${point(radius, next)}Z`).lineWidth(1.6).fillAndStroke(tones[row.tone], "#ffffff");
          angle = next;
        }
      }
      doc.circle(cx, cy, 27).fill("#ffffff");
      const center = chart.center || number(sum);
      const size = center.length > 5 ? 10 : 15;
      pdf.put(center, cx - 27, cy - size * 0.75, 54, { size, bold: true }, { max: 1, align: "center" });
      const left = cx + radius + 14;
      const room = x + width - left;
      const start = cy - (chart.data.length * 17) / 2;
      chart.data.forEach((row, index) => {
        const top = start + index * 17;
        doc.roundedRect(left, top + 3, 8, 8, 2).fill(tones[row.tone]);
        const value = `${number(row.value)} · ${Math.round((row.value / sum) * 100)}%`;
        const valueWidth = pdf.layout(value, 200, { size: 8, bold: true })[0].width;
        pdf.put(row.label, left + 13, top + 1, room - valueWidth - 18, { size: 8 }, { max: 1 });
        pdf.put(value, x + width - valueWidth - 1, top + 1, valueWidth + 1, { size: 8, bold: true }, { max: 1, align: "right" });
      });
    },
  },
};

function chartCards(pdf, items) {
  const { doc, box, page } = pdf;
  const most = page.width > 600 ? 3 : 2;
  const gap = 12;
  const title = { size: 8.5, bold: true, color: "#ffffff" };
  for (let start = 0; start < items.length; start += most) {
    const row = items.slice(start, start + most);
    const width = (page.width - gap * (row.length - 1)) / row.length;
    const inner = Math.max(...row.map((chart) => charts[chart.kind].height(chart) + (chart.note ? 13 : 0)));
    const height = inner + 36;
    pdf.room(height + 18);
    pdf.y += 9;
    row.forEach((chart, index) => {
      const x = box.left + index * (width + gap);
      card(doc, x, pdf.y, width, height, { radius: 10 });
      const line = pdf.layout(chart.title, width - 60, title)[0];
      const pill = line.width + 28;
      doc.roundedRect(x + (width - pill) / 2, pdf.y - 9, pill, 18, 9).fill(accents[(start + index) % 5]);
      pdf.drawLine(line, x + (width - line.width) / 2, pdf.y - 6.5, line.width, title);
      let top = pdf.y + 20;
      if (chart.note) {
        pdf.put(chart.note, x + 14, top - 4, width - 28, { size: 7.5, color: colors.muted }, { max: 1, align: "center" });
        top += 13;
      }
      const own = charts[chart.kind].height(chart);
      charts[chart.kind].draw(pdf, chart, x + 14, top + Math.max(0, (inner - (chart.note ? 13 : 0) - own) / 2), width - 28, own);
    });
    pdf.y += height + 12;
  }
}

// The week as seven columns. The table below it always lists the same items.
function week(pdf, days) {
  const { doc, box, page } = pdf;
  const gap = 5;
  const width = (page.width - gap * (days.length - 1)) / days.length;
  const title = { size: 8, bold: true };
  const small = { size: 7, color: colors.muted };
  const columns = days.map((day) => day.items.map((item) => {
    const lines = pdf.layout(item.title, width - 18, title).slice(0, 3);
    const detail = [item.time, item.type].filter(Boolean).join(" · ");
    return { ...item, lines, detail, height: lines.length * 12 + (detail ? 11 : 0) + (item.status ? 14 : 0) + 9 };
  }));
  const height = Math.max(70, ...columns.map((items) => total(items.map((item) => item.height + 5)))) + 32;
  if (height > page.height) return;
  pdf.room(height + 10);
  days.forEach((day, index) => {
    const x = box.left + index * (width + gap);
    card(doc, x, pdf.y, width, height);
    doc.roundedRect(x, pdf.y, width, 22, 8).fill(index > 4 ? "#0b7a88" : colors.brand);
    doc.rect(x, pdf.y + 12, width, 10).fill(index > 4 ? "#0b7a88" : colors.brand);
    pdf.put(day.label, x + 3, pdf.y + 4.5, width - 6, { size: 8.5, bold: true, color: "#ffffff" }, { max: 1, align: "center" });
    let top = pdf.y + 28;
    if (!columns[index].length) pdf.put("Free", x, top + 14, width, small, { align: "center" });
    for (const item of columns[index]) {
      const [fill, ink] = chips[item.tone];
      doc.roundedRect(x + 5, top, width - 10, item.height, 5).fill(fill);
      doc.rect(x + 5, top + 4, 2.5, item.height - 8).fill(ink);
      let at = top + 3;
      if (item.detail) { pdf.put(item.detail, x + 12, at, width - 18, small, { max: 1 }); at += 11; }
      item.lines.forEach((line) => { pdf.drawLine(line, x + 12, at, width - 18, title); at += 12; });
      if (item.status) pdf.put(item.status, x + 12, at + 1, width - 18, { size: 7, bold: true, color: ink }, { max: 1 });
      top += item.height + 5;
    }
  });
  pdf.y += height + 14;
}

function columnWidths(pdf, block, style, total, chipColumn) {
  const padding = (index) => (chipColumn[index] ? 24 : 12);
  const sample = block.rows.length > 300 ? block.rows.filter((_, index) => index % Math.ceil(block.rows.length / 300) === 0) : block.rows;
  const textWidth = (value, bold) => Math.max(...pdf.layout(String(value).slice(0, 200), 100000, { ...style, bold }).map((line) => line.width));
  const wanted = block.head.map((head, index) => Math.max(textWidth(head, true), ...sample.map((row) => textWidth(row[index], false))) + padding(index));
  const least = block.head.map((head, index) => {
    const words = [head, ...sample.map((row) => row[index])].flatMap((value) => String(value).slice(0, 200).split(/\s+/)).filter(Boolean);
    const longest = words.reduce((best, word) => (word.length > best.length ? word : best), "");
    return Math.min(wanted[index], Math.min(textWidth(longest, true) + padding(index), total / 4));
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

const toneOf = (value) => (typeof value === "string" ? chipTone.get(value.toLowerCase()) || (/^done\b/i.test(value) ? "good" : null) : null);

function table(pdf, block) {
  const { doc, box } = pdf;
  const style = { size: block.head.length > 7 ? 7.5 : 9 };
  const height = pdf.lineHeight(style);
  const chipColumn = block.head.map((head) => chipColumns.has(head.toLowerCase()));
  const widths = columnWidths(pdf, block, style, pdf.page.width, chipColumn);
  const starts = widths.map((_, index) => box.left + widths.slice(0, index).reduce((sum, value) => sum + value, 0));
  const width = total(widths);
  const cellLines = (row, bold) => row.map((cell, index) => pdf.layout(cell === "" ? "–" : cell, widths[index] - (chipColumn[index] ? 23 : 11), { ...style, bold }));
  const head = cellLines(block.head, true);
  const headHeight = Math.max(...head.map((lines) => lines.length)) * height + 11;

  const drawHead = () => {
    doc.roundedRect(box.left, pdf.y, width, headHeight, 6).fill(colors.navy);
    doc.rect(box.left, pdf.y + headHeight - 8, width, 8).fill(colors.navy);
    doc.rect(box.left, pdf.y + headHeight - 2, width, 2).fill(colors.gold);
    head.forEach((lines, index) => lines.forEach((line, at) => pdf.drawLine(line, starts[index] + 6, pdf.y + 4.5 + at * height, widths[index] - 11, { ...style, bold: true, color: "#ffffff" })));
    pdf.y += headHeight;
  };
  pdf.room(headHeight + height * 2 + 9);
  drawHead();
  block.rows.forEach((row, rowIndex) => {
    let lines = cellLines(row, false);
    const rowTones = row.map((cell, index) => (chipColumn[index] && lines[index].length === 1 ? toneOf(cell) : null));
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
      doc.rect(box.left, pdf.y, width, rowHeight).fill(rowIndex % 2 ? "#edf3fd" : "#ffffff");
      lines.forEach((cell, index) => cell.slice(0, count).forEach((line, at) => {
        const top = pdf.y + 4.5 + at * height;
        if (!rowTones[index]) return pdf.drawLine(line, starts[index] + 6, top, widths[index] - 11, style);
        const [fill, ink] = chips[rowTones[index]];
        doc.roundedRect(starts[index] + 4, top - 1, line.width + 14, height + 1, height / 2).fill(fill);
        pdf.drawLine(line, starts[index] + 11, top - 0.5, line.width, { ...style, bold: false, color: ink });
      }));
      doc.moveTo(box.left, pdf.y + rowHeight).lineTo(box.left + width, pdf.y + rowHeight).lineWidth(0.6).strokeColor(colors.line).stroke();
      pdf.y += rowHeight;
      lines = lines.map((cell) => cell.slice(count));
    }
  });
  pdf.y += 13;
}

function photos(pdf, items) {
  const { doc, box, page } = pdf;
  const gap = 12;
  const width = (page.width - gap * 2) / 3;
  const style = { size: 8, bold: true };
  for (let start = 0; start < items.length; start += 3) {
    const row = items.slice(start, start + 3).map((image) => ({ image, size: fitImage(image, width - 14, 165), lines: image.caption ? pdf.layout(image.caption, width - 16, style).slice(0, 3) : [] }));
    const tall = Math.max(...row.map((cell) => cell.size.height));
    const height = tall + Math.max(...row.map((cell) => cell.lines.length)) * 12 + 20;
    pdf.room(height + 10);
    row.forEach(({ image, size, lines }, index) => {
      const x = box.left + index * (width + gap);
      card(doc, x, pdf.y, width, height);
      try {
        doc.image(image.data, x + (width - size.width) / 2, pdf.y + 7 + (tall - size.height) / 2, size);
      } catch {
        pdf.put("Photo could not be read", x, pdf.y + tall / 2, width, { size: 8, color: colors.muted }, { align: "center" });
      }
      lines.forEach((line, at) => pdf.drawLine(line, x + (width - line.width) / 2, pdf.y + tall + 12 + at * 12, line.width, style));
    });
    pdf.y += height + 10;
  }
  pdf.y += 4;
}

function textCard(pdf, block) {
  const style = { size: 10 };
  const { doc, box, page } = pdf;
  const label = block.label ? pdf.layout(block.label, page.width - 28, { ...style, bold: true }) : [];
  const lines = pdf.layout(block.text, page.width - 28, style);
  const height = (label.length + lines.length) * 15 + 15;
  if (height > page.height / 2) {
    if (block.label) pdf.text(block.label, { ...style, bold: true }, { after: 0 });
    return pdf.text(block.text, style, { after: 9 });
  }
  pdf.room(height + 8);
  card(doc, box.left, pdf.y, page.width, height);
  doc.rect(box.left, pdf.y + 7, 3, height - 14).fill(colors.teal);
  [...label, ...lines].forEach((line, index) => pdf.drawLine(line, box.left + 14, pdf.y + 7 + index * 15, page.width - 28, { ...style, bold: index < label.length }));
  pdf.y += height + 8;
}

function list(pdf, block) {
  const { doc, box, page } = pdf;
  const style = { size: 10 };
  block.items.forEach((item, index) => {
    pdf.room(20);
    const rtl = isRtl(item);
    const x = rtl ? box.left + page.width - 16 : box.left + 2;
    if (block.ordered) {
      doc.roundedRect(x, pdf.y, 16, 15, 4).fill(accents[index % 5]);
      pdf.put(String(index + 1), x, pdf.y + 1, 16, { size: 8.5, bold: true, color: "#ffffff" }, { max: 1, align: "center" });
    } else doc.circle(x + 7, pdf.y + 7.5, 2.6).fill(colors.teal);
    pdf.text(item, style, { x: rtl ? box.left : box.left + 25, width: page.width - 25, after: 4 });
  });
  pdf.y += 6;
}

function drawBlocks(pdf, blocks) {
  for (const block of blocks) {
    if (block.type === "heading") heading(pdf, block.text);
    else if (block.type === "text") textCard(pdf, block);
    else if (block.type === "list") list(pdf, block);
    else if (block.type === "stats") stats(pdf, block.items);
    else if (block.type === "charts") chartCards(pdf, block.items);
    else if (block.type === "week") week(pdf, block.days);
    else if (block.type === "images") photos(pdf, block.items);
    else if (block.tiles) stats(pdf, block.rows);
    else table(pdf, block);
  }
}

/* ================= Lesson template ================= */

// A lesson's parts in the template's order (also used for the Word file and the web page).
// A first step called warm-up or introduction fills "Introduction"; a last step that checks or
// wraps up fills "Conclusion"; every other step is an activity.
function lessonParts(lesson) {
  const steps = [...lesson.steps];
  const stepText = (step) => [step.title + (step.minutes ? ` (${step.minutes} min)` : ""), step.detail].filter(Boolean).join("\n");
  const intro = steps.length > 1 && /warm|intro|start|hook|recap/i.test(steps[0].title) ? stepText(steps.shift()) : "";
  const conclusion = steps.length > 1 && /check|conclu|clos|wrap|review|exit|reflect|summar/i.test(steps.at(-1).title) ? stepText(steps.pop()) : "";
  return {
    intro,
    activities: steps,
    cards: [
      { title: "Success criteria", note: "Learners must be able to:", icon: "target", color: "#2868eb", fill: "#eaf1ff", items: lesson.objectives },
      { title: "Teaching, learning and assessment resources", icon: "book", color: "#15774a", fill: "#e6f6ed", items: lesson.resources },
      { title: "Support", icon: "help", color: "#0b7a88", fill: "#e3f6f7", items: [lesson.struggle && `If they struggle: ${lesson.struggle}`, lesson.challenge && `To stretch them: ${lesson.challenge}`].filter(Boolean) },
      { title: "Conclusion", icon: "check", color: "#6d45d9", fill: "#f1ecff", items: conclusion ? [conclusion] : [] },
      { title: "Homework", icon: "house", color: "#b85c00", fill: "#fff3e0", items: lesson.homework ? [lesson.homework] : [] },
      ...(lesson.tip ? [{ title: "Tip for parents", icon: "message", color: "#0e2a4d", fill: "#eaeff7", items: [lesson.tip] }] : []),
    ],
    evaluation: [
      { title: "Success", color: "#15774a", items: lesson.success },
      { title: "Challenges", color: "#b85c00", items: lesson.challenges },
      { title: "Way forward", color: "#2868eb", items: lesson.forward },
    ],
  };
}

const ruleGap = 17;
function rules(doc, x, y, width, count) {
  for (let index = 1; index <= count; index += 1) {
    doc.moveTo(x, y + index * ruleGap - 3).lineTo(x + width, y + index * ruleGap - 3).lineWidth(0.7).dash(1.5, { space: 2 }).strokeColor(colors.rule).stroke().undash();
  }
}

function lessonHeader(pdf, lesson) {
  const { doc } = pdf;
  const { width } = doc.page;
  doc.rect(0, 0, width, 42).fill(colors.navy);
  doc.polygon([214, 0], [430, 0], [416, 42], [200, 42]).fill(colors.gold);
  doc.polygon([430, 0], [440, 0], [426, 42], [416, 42]).fill(colors.teal);
  pdf.put("EDUPILOT", 92, 6, 110, { size: 13, bold: true, color: "#ffffff" }, { max: 1 });
  pdf.put("HOME SCHOOLING", 92, 23, 110, { size: 7.5, bold: true, color: "#7fe3de" }, { max: 1 });
  pdf.put(slogan, 218, 13, 194, { size: 10, bold: true, color: colors.navy }, { max: 1, align: "center" });
  pdf.put(lesson.kind.toUpperCase(), 446, 8, 122, { size: 9.5, bold: true, color: "#ffffff" }, { max: 1, align: "right" });
  pdf.put(lesson.duration, 446, 22, 122, { size: 8.5, color: "#ffd489" }, { max: 1, align: "right" });
  drawLogo(doc, 26, 7, 58);
  const big = { size: 27, bold: true };
  const first = pdf.layout("LESSON", 300, big)[0];
  pdf.drawLine(first, 94, 41, first.width, big);
  pdf.put("PLAN", 94 + first.width + 9, 41, 200, { ...big, color: colors.brand }, { max: 1 });
  doc.moveTo(28, 85).lineTo(width - 28, 85).lineWidth(1.4).strokeColor(colors.teal).stroke();
  doc.circle(28, 85, 2.6).fill(colors.gold).circle(width - 28, 85, 2.6).fill(colors.gold);

  // Facts: the lesson's name on its own line, then two columns.
  const value = { size: 9.5, bold: true };
  const label = { size: 7.5, bold: true, color: colors.brand };
  const half = (width - 56 - 40) / 2;
  const measure = (name, text, room) => {
    const labelWidth = pdf.layout(`${name.toUpperCase()}:`, 200, label)[0].width + 6;
    return { name, labelWidth, room, lines: pdf.layout(text, room - labelWidth, value).slice(0, 2) };
  };
  const rows = [[measure("Lesson", lesson.title, width - 56 - 28)]];
  for (let index = 0; index < lesson.facts.length; index += 2) rows.push(lesson.facts.slice(index, index + 2).map(([name, text]) => measure(name, text, half)));
  const heights = rows.map((row) => Math.max(...row.map((cell) => cell.lines.length)) * 13.5 + 5);
  const height = total(heights) + 13;
  card(doc, 28, 94, width - 56, height, { fill: "#fff9ec", border: "#f3d391" });
  let top = 101;
  rows.forEach((row, rowIndex) => {
    row.forEach((cell, index) => {
      const x = 42 + index * (half + 12);
      pdf.put(`${cell.name.toUpperCase()}:`, x, top + 1.5, cell.labelWidth, label, { max: 1 });
      cell.lines.forEach((line, at) => pdf.drawLine(line, x + cell.labelWidth, top + at * 13.5, cell.room - cell.labelWidth, value));
      doc.moveTo(x + cell.labelWidth, top + cell.lines.length * 13.5 + 1.5).lineTo(x + cell.room, top + cell.lines.length * 13.5 + 1.5).lineWidth(0.6).dash(1.5, { space: 2 }).strokeColor(colors.rule).stroke().undash();
    });
    top += heights[rowIndex];
  });
  return 94 + height + 10;
}

function iconBadge(pdf, name, x, y, size, color) {
  const { doc } = pdf;
  doc.circle(x + size / 2, y + size / 2, size / 2).fill(color);
  doc.save().translate(x + size * 0.21, y + size * 0.21).scale((size * 0.58) / 24).path(icons[name]).lineWidth(2.2).lineCap("round").lineJoin("round").stroke("#ffffff").restore();
}

function lessonPage(pdf, lesson) {
  const { doc } = pdf;
  pdf.addPage({ landscape: false, lesson: true });
  const firstPage = doc.bufferedPageRange().count - 1;
  const top = lessonHeader(pdf, lesson);
  const parts = lessonParts(lesson);
  const pageBottom = doc.page.height - 38;
  const body = { size: 9 };
  const step = 13.5;
  const left = { x: 28, width: 178 };
  const right = { x: 218, width: doc.page.width - 28 - 218 };

  /* measure */
  const bulletLines = (items, width) => items.flatMap((item) => pdf.layout(item, width - 11, body).map((line, index) => ({ line, bullet: index === 0 })));
  const measureCard = (part, width) => {
    const title = pdf.layout(part.title.toUpperCase(), width - 48, { size: 8.5, bold: true });
    const head = Math.max(32, title.length * 12.5 + (part.note ? 11 : 0) + 10);
    const lines = bulletLines(part.items, width - 22);
    return { ...part, title, head, lines, height: head + (lines.length ? lines.length * step : 2 * ruleGap) + 8 };
  };
  let cards = parts.cards.map((part) => measureCard(part, left.width));
  let wide = []; // cards that moved under the steps
  const activities = parts.activities.length ? parts.activities : Array.from({ length: 5 }, () => ({ title: "", detail: "", minutes: 0 }));
  const sections = [
    { icon: "present", color: "#2868eb", title: "Introduction", lines: parts.intro ? pdf.layout(parts.intro, right.width - 32, body) : [] },
    ...activities.map((activity, index) => ({
      number: String(index + 1).padStart(2, "0"), color: accents[index % 5],
      title: activity.title ? `${activity.title}${activity.minutes ? ` · ${activity.minutes} min` : ""}` : `Activity ${index + 1}`,
      lines: activity.detail ? pdf.layout(activity.detail, right.width - 32, body) : [],
    })),
  ].map((part) => {
    const title = pdf.layout(part.title, right.width - 32, { size: 10, bold: true });
    return { ...part, title, height: Math.max(24, title.length * 15 + 5) + (part.lines.length ? part.lines.length * step + 5 : 2 * ruleGap) + 6 };
  });
  const stepsHead = 26;
  const third = (doc.page.width - 56 - 24) / 3;
  const evaluation = parts.evaluation.map((part) => ({ ...part, lines: bulletLines(part.items, third - 12).slice(0, 24) }));
  const evaluationBody = Math.max(4 * ruleGap, Math.max(...evaluation.map((part) => part.lines.length)) * step + 8);
  const evaluationHeight = 34 + 20 + evaluationBody + 10;

  /* share out free space, so a short plan still fills the page with room to write */
  const free = pageBottom - evaluationHeight - 10 - top;
  const stepsNeed = total(sections.map((part) => part.height)) + stepsHead;
  const cardsNeed = (list) => total(list.map((part) => part.height + 7)) - (list.length ? 7 : 0);
  // A full left column passes its last cards to the right one when that keeps the plan on one page.
  for (let keep = cards.length; keep > 0; keep -= 1) {
    const moved = parts.cards.slice(keep).map((part) => measureCard(part, right.width));
    if (cardsNeed(cards.slice(0, keep)) > free) continue;
    if (stepsNeed + cardsNeed(moved) <= free) { cards = cards.slice(0, keep); wide = moved; }
    break;
  }
  const leftNeed = cardsNeed(cards);
  const rightNeed = stepsNeed + cardsNeed(wide);
  let notes = 0;
  if (leftNeed <= free && rightNeed <= free) {
    cards.forEach((part) => { part.height += (free - leftNeed) / cards.length; });
    let spare = free - rightNeed;
    const each = Math.min(3 * ruleGap, spare / sections.length);
    sections.forEach((part) => { part.height += each; });
    spare -= each * sections.length;
    if (spare > 60) notes = spare;
    else sections.forEach((part) => { part.height += spare / sections.length; });
  }

  /* draw: the two columns run down the pages on their own */
  const flow = (column) => {
    let page = firstPage;
    let y = top;
    doc.switchToPage(page);
    return {
      get y() { return y; },
      get page() { return page; },
      left: () => pageBottom - y,
      move(height) { y += height; },
      next() {
        page += 1;
        if (page >= doc.bufferedPageRange().count) pdf.addPage({ landscape: false, title: lesson.title });
        else doc.switchToPage(page);
        y = 48;
      },
      ...column,
    };
  };
  const drawBullets = (lines, x, y, width, color) => lines.forEach(({ line, bullet }, index) => {
    if (bullet) doc.circle(line.rtl ? x + width - 2 : x + 2, y + index * step + 7, 1.7).fill(color);
    pdf.drawLine(line, line.rtl ? x : x + 11, y + index * step, width - 11, body);
  });

  const a = flow(left);
  const drawCard = (part, column) => {
    let { lines } = part;
    let height = part.height;
    if (height > column.left() && height <= pageBottom - 48) column.next();
    let started = false;
    do {
      const head = started ? 8 : part.head;
      if (column.left() < head + step * 2) column.next();
      const count = Math.min(lines.length, Math.max(1, Math.floor((column.left() - head - 8) / step)));
      if (started || count < lines.length) height = head + count * step + 8;
      height = Math.min(height, column.left());
      card(doc, column.x, column.y, column.width, height, { fill: part.fill, border: part.color });
      if (!started) {
        iconBadge(pdf, part.icon, column.x + 8, column.y + 7, 24, part.color);
        part.title.forEach((line, index) => pdf.drawLine(line, column.x + 38, column.y + 6 + index * 12.5, column.width - 46, { size: 8.5, bold: true, color: part.color }));
        if (part.note) pdf.put(part.note, column.x + 38, column.y + 6 + part.title.length * 12.5, column.width - 46, { size: 7.5, color: colors.muted }, { max: 1 });
      }
      const y = column.y + head;
      drawBullets(lines.slice(0, count), column.x + 11, y, column.width - 22, part.color);
      const open = Math.floor((height - head - count * step - 6) / ruleGap);
      if (count === lines.length && open > 0) rules(doc, column.x + 11, y + count * step, column.width - 22, open);
      column.move(height + 7);
      lines = lines.slice(count);
      started = true;
    } while (lines.length);
  };
  cards.forEach((part) => drawCard(part, a));

  const b = flow(right);
  const titleRow = (part) => {
    const head = Math.max(24, part.title.length * 15 + 5);
    if (part.number) {
      doc.roundedRect(b.x, b.y, 24, 19, 4).fill(part.color);
      pdf.put(part.number, b.x, b.y + 2, 24, { size: 10, bold: true, color: "#ffffff" }, { max: 1, align: "center" });
    } else iconBadge(pdf, part.icon, b.x, b.y - 2, 24, part.color);
    part.title.forEach((line, index) => pdf.drawLine(line, b.x + 32, b.y + 1.5 + index * 15, b.width - 32, { size: 10, bold: true, color: part.color }));
    return head;
  };
  const drawSection = (part) => {
    if (part.height > b.left() && (part.height <= pageBottom - 48 || b.left() < 60)) b.next();
    const height = part.height;
    const startPage = b.page;
    const startY = b.y;
    b.move(titleRow(part));
    for (const line of part.lines) {
      if (b.left() < step) b.next();
      pdf.drawLine(line, b.x + 32, b.y, b.width - 32, body);
      b.move(step);
    }
    if (b.page !== startPage) return b.move(10);
    const open = Math.floor((startY + height - 7 - b.y) / ruleGap);
    if (open > 0) rules(doc, b.x + 32, b.y, b.width - 32, open);
    b.move(startY + height - b.y);
    if (part.line !== false) doc.moveTo(b.x, b.y - 5).lineTo(b.x + b.width, b.y - 5).lineWidth(0.7).strokeColor(colors.line).stroke();
  };
  drawSection(sections[0]);
  if (b.left() < 80) b.next();
  iconBadge(pdf, "steps", b.x, b.y - 2, 22, "#6d45d9");
  pdf.put("DEVELOPMENTAL STEPS", b.x + 32, b.y + 1, b.width - 32, { size: 10, bold: true, color: "#6d45d9" }, { max: 1 });
  b.move(stepsHead);
  sections.slice(1).forEach(drawSection);
  wide.forEach((part) => drawCard(part, b));
  if (notes) drawSection({ icon: "pencil", color: colors.navy, title: pdf.layout("Notes", 200, { size: 10, bold: true }), lines: [], height: notes, line: false });

  /* evaluation */
  const last = a.page > b.page || (a.page === b.page && a.y > b.y) ? a : b;
  doc.switchToPage(last.page);
  if (last.left() < evaluationHeight) last.next();
  const y = last.page === firstPage ? pageBottom - evaluationHeight : last.y + 4;
  card(doc, 28, y, doc.page.width - 56, evaluationHeight, { fill: "#eaf1ff", border: colors.brand });
  iconBadge(pdf, "bulb", 38, y + 6, 24, colors.navy);
  pdf.put("LESSON EVALUATION (Reflection)", 70, y + 10, 300, { size: 10.5, bold: true, color: colors.navy }, { max: 1 });
  evaluation.forEach((part, index) => {
    const x = 40 + index * third;
    doc.rect(x, y + 34, third - 1, 20).fill(part.color);
    pdf.put(part.title.toUpperCase(), x, y + 37, third, { size: 9, bold: true, color: "#ffffff" }, { max: 1, align: "center" });
    doc.rect(x, y + 54, third - 1, evaluationBody).fill("#ffffff");
    if (part.lines.length) drawBullets(part.lines, x + 6, y + 58, third - 12, part.color);
    else rules(doc, x + 6, y + 54, third - 13, Math.floor(evaluationBody / ruleGap));
  });
  // The rest of a last page is room for notes.
  const open = pageBottom - y - evaluationHeight - 14;
  if (open > 90) {
    const from = y + evaluationHeight + 14;
    iconBadge(pdf, "pencil", 28, from, 24, colors.navy);
    pdf.put("Notes", 60, from + 3, 200, { size: 10, bold: true }, { max: 1 });
    rules(doc, 28, from + 24, doc.page.width - 56, Math.floor((open - 24) / ruleGap));
  }
}

/* ================= The document ================= */

function renderPdf(document) {
  const { lessons } = document;
  const blocks = lessons.length ? document.blocks.filter((block) => !block.inLesson) : document.blocks;
  const landscape = blocks.some((block) => (block.type === "table" && block.head.length > 7) || block.type === "week");
  const pdf = pdfWriter(document.title);
  const { doc } = pdf;
  doc.info.Title = document.title;
  doc.info.Author = "EduPilot Home Schooling";
  doc.info.Creator = "EduPilot";
  const done = new Promise((resolve, reject) => {
    const parts = [];
    doc.on("data", (part) => parts.push(part));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
  });

  const report = (cover) => {
    pdf.addPage({ landscape, cover });
    if (cover) {
      coverBand(pdf, document);
      metaCard(pdf, document.meta);
    }
    drawBlocks(pdf, blocks);
    if (document.footer) {
      pdf.y += 4;
      pdf.text(document.footer, { size: 8, color: colors.muted });
    }
  };
  // One lesson: the template first, then its results. Several: the list first, then each lesson.
  if (lessons.length !== 1) report(true);
  lessons.forEach((lesson) => lessonPage(pdf, lesson));
  if (lessons.length === 1 && blocks.length) {
    doc.switchToPage(doc.bufferedPageRange().count - 1);
    report(false);
  }

  const { count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(index);
    footerBand(pdf, index, count);
  }
  doc.end();
  return done;
}

module.exports = { renderPdf, lessonParts, isRtl, fitImage, colors, tones, logo, slogan, chartKinds: Object.keys(charts) };
