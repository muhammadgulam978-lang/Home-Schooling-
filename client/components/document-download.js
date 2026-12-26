// Download and export window used by lesson plans, learning plans and every report.
// A screen puts downloadButton("key") in its markup and calls registerDownload("key", build).
// build() returns the document (see document-export.js) from the records on screen; the server
// turns it into a real PDF, Word, Excel, CSV, web page or text file. The PDF is shown here first.
// Styles: client/styles/document-download.css.
import { icon, escapeHtml } from "../utils.js";

const formats = [
  ["pdf", "PDF", "To view, print or send"],
  ["docx", "Word", "To edit (.docx)"],
  ["xlsx", "Excel", "Tables in sheets (.xlsx)"],
  ["csv", "CSV", "Plain table for any app"],
  ["html", "Web page", "Opens in a browser"],
  ["txt", "Text", "Plain words only"],
];

const builders = new Map();
let current = null;

/* ---------- for the screens ---------- */

export function registerDownload(key, build) {
  builders.set(key, build);
}

// id: which record, when a screen lists several (passed on to build).
export function downloadButton(key, { id = "", label = "Download", tone = "secondary", small = false, disabled = false } = {}) {
  return `<button class="ep-button ep-button-${tone} ${small ? "cl-small" : ""}" type="button" data-doc-download="${escapeHtml(key)}" data-doc-id="${escapeHtml(id)}" ${disabled ? "disabled" : ""}>${icon("download")}${escapeHtml(label)}</button>`;
}

// Short ways to write blocks; empty ones disappear.
export const block = {
  heading: (text) => ({ type: "heading", text }),
  text: (text, label = "") => (text ? { type: "text", text, label } : null),
  list: (items, ordered = false) => (items?.length ? { type: "list", items, ordered } : null),
  stats: (items) => ({ type: "stats", items: items.map(([label, value]) => [label, String(value ?? "–")]) }),
  table: (head, rows, options = {}) => (rows?.length ? { type: "table", head, rows, ...options } : null),
  charts: (...items) => ({ type: "charts", items: items.filter((item) => item?.data.length) }),
  // A heading with its content, or nothing when there is no content.
  section: (title, ...content) => {
    const shown = content.flat().filter(Boolean);
    return shown.length ? [{ type: "heading", text: title }, ...shown] : [];
  },
};

// Charts for the PDF and the web page. The document's tables hold the same numbers for every format.
// Tones: good, info, warn, bad, neutral for a state; leave the tone out when it says nothing.
const largest = 10;
const shorten = (rows) => (rows.length > largest ? { rows: rows.slice(0, largest), note: `First ${largest} of ${rows.length}. The table lists all.` } : { rows, note: "" });

export const chart = {
  // parts: [[label, value, tone]]
  donut: (title, parts, center = "") => ({ kind: "donut", title, center, data: parts.map(([label, value, tone]) => ({ label, value: Number(value) || 0, tone })) }),
  // rows: [[label, value, words shown beside it, tone]]; max 100 for percentages
  bars: (title, rows, { max = 0, tone = "one" } = {}) => {
    const shown = shorten(rows);
    return { kind: "bars", title, max, tone, note: shown.note, data: shown.rows.map(([label, value, display, own]) => ({ label, value: Number(value) || 0, display: String(display ?? value), tone: own })) };
  },
  // series: [[name, tone]]; rows: [[label, [values]]]
  stacked: (title, series, rows) => {
    const shown = shorten(rows);
    return { kind: "stacked", title, note: shown.note, series: series.map(([name, tone]) => ({ name, tone })), data: shown.rows.map(([label, values]) => ({ label, values })) };
  },
};

// How many records have each key: tally(goals, (goal) => goal.status).achieved
export const tally = (items, keyOf) => items.reduce((counts, item) => ({ ...counts, [keyOf(item)]: (counts[keyOf(item)] || 0) + 1 }), {});

/* ---------- files ---------- */

async function requestFile(format, documentData) {
  const response = await fetch("/api/documents/export", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ format, document: { ...documentData, blocks: documentData.blocks.flat().filter(Boolean) } }),
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.error || (response.status === 413 ? "This document is too large to export." : "The file couldn't be made. Try again."));
  }
  const name = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") || "")?.[1];
  const plain = /filename="?([^";]+)"?/i.exec(response.headers.get("Content-Disposition") || "")?.[1];
  return { blob: await response.blob(), name: name ? decodeURIComponent(name) : plain || `edupilot.${format}` };
}

function save({ blob, name }) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/* ---------- the window ---------- */

function close() {
  if (!current) return;
  if (current.previewUrl) URL.revokeObjectURL(current.previewUrl);
  current.host.remove();
  current.opener?.focus?.();
  current = null;
}

function setStatus(view, message, isError = false) {
  const status = view.host.querySelector("[data-doc-status]");
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

async function showPreview(view) {
  const area = view.host.querySelector("[data-doc-preview]");
  const open = view.host.querySelector("[data-doc-open]");
  const turn = ++view.turn;
  open.hidden = true;
  area.innerHTML = '<p class="dd-wait" role="status">Preparing the PDF…</p>';
  try {
    view.document = await view.build({ id: view.id, includePrivate: view.includePrivate });
    const file = await requestFile("pdf", view.document);
    if (current !== view || turn !== view.turn) return;
    if (view.previewUrl) URL.revokeObjectURL(view.previewUrl);
    view.pdf = file;
    view.previewUrl = URL.createObjectURL(file.blob);
    view.host.querySelector("[data-doc-title]").textContent = view.document.title;
    open.href = view.previewUrl;
    open.hidden = false;
    // Phones can't show a PDF inside a page; they get the Open button instead.
    area.innerHTML = navigator.pdfViewerEnabled === false
      ? '<p class="dd-wait">Use "Open PDF" to view it on this device.</p>'
      : `<iframe title="PDF preview" src="${view.previewUrl}"></iframe>`;
    setStatus(view, "");
  } catch (error) {
    if (current !== view || turn !== view.turn) return;
    area.innerHTML = '<p class="dd-wait">No preview.</p>';
    setStatus(view, error.message, true);
  }
}

function openWindow(button) {
  const build = builders.get(button.dataset.docDownload);
  if (!build) return;
  close();
  const host = document.createElement("div");
  host.className = "dd-overlay";
  host.innerHTML = `<div class="dd-window" role="dialog" aria-modal="true" aria-labelledby="dd-title">
    <header><div><p>View and download</p><h2 id="dd-title" data-doc-title>Preparing…</h2></div>
      <button class="ep-icon-button" type="button" data-doc-close aria-label="Close">${icon("close")}</button></header>
    <div class="dd-body">
      <div class="dd-preview" data-doc-preview></div>
      <div class="dd-side">
        <h3>Download as</h3>
        <div class="dd-formats">${formats.map(([key, label, hint]) => `<button type="button" data-doc-format="${key}">${icon("download")}<span><strong>${label}</strong><small>${hint}</small></span></button>`).join("")}</div>
        ${build.hasPrivate?.() ? '<label class="dd-private"><input type="checkbox" data-doc-private><span>Include my private notes</span></label>' : ""}
        <a class="ep-button ep-button-secondary" data-doc-open target="_blank" rel="noopener" hidden>${icon("external")}Open PDF in a new tab</a>
        <p class="dd-status" data-doc-status role="status" aria-live="polite"></p>
      </div>
    </div>
  </div>`;
  document.body.append(host);
  current = { host, build, id: button.dataset.docId, opener: button, includePrivate: false, turn: 0 };
  host.querySelector("[data-doc-close]").focus();
  void showPreview(current);
}

document.addEventListener("click", async (event) => {
  const opener = event.target.closest?.("[data-doc-download]");
  if (opener) return openWindow(opener);
  if (!current) return;
  if (event.target === current.host || event.target.closest?.("[data-doc-close]")) return close();
  const button = event.target.closest?.("[data-doc-format]");
  if (!button) return;
  const view = current;
  const format = button.dataset.docFormat;
  button.disabled = true;
  setStatus(view, "Making the file…");
  try {
    view.document ??= await view.build({ id: view.id, includePrivate: view.includePrivate });
    save(format === "pdf" && view.pdf ? view.pdf : await requestFile(format, view.document));
    setStatus(view, "Downloaded.");
  } catch (error) {
    setStatus(view, error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.addEventListener("change", (event) => {
  if (!current || !event.target.matches?.("[data-doc-private]")) return;
  current.includePrivate = event.target.checked;
  // The next file must match the choice, so the old one is dropped at once.
  current.document = null;
  current.pdf = null;
  void showPreview(current);
});

document.addEventListener("keydown", (event) => {
  if (!current) return;
  if (event.key === "Escape") return close();
  if (event.key !== "Tab") return;
  const stops = [...current.host.querySelectorAll("button:not(:disabled), a[href]:not([hidden]), input")];
  const edge = event.shiftKey ? stops[0] : stops.at(-1);
  if (document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? stops.at(-1) : stops[0]).focus();
});

window.addEventListener("hashchange", close);
