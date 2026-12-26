// Teach → Assign & check work (teach-work), Portfolio (teach-portfolio),
// Starting checks (teach-checks) and Reports (teach-reports).
// Work is Schoolwork in the parent's "Home teaching" course; portfolio files are the parent's My materials.
import { icon, escapeHtml } from "../utils.js";
import { epBadge, epEmptyState, epStat } from "../components/ui-kit.js";
import {
  api, toast, currentRoute, teachShell, hero, errorCard, loading, modalFrame, setModal, closeModal, setStatus,
  loadLearners, chosenLearner, learnerPicker, taughtLearners, noTaughtChildren, goalBadge, goalStatusInfo, levelBadge, levelInfo, ratingInfo,
  dayKey, todayKey, addDays, formatDay, formatWhen, minutesText, localInputValue, subjectField, formObject, busy,
} from "../components/teach-common.js";
import { registerDownload, downloadButton, block, chart } from "../components/document-download.js";

export const recordRoutes = new Set(["teach-work", "teach-portfolio", "teach-checks", "teach-reports"]);

const titles = {
  "teach-work": ["Assign & check work", "TEACH · SET WORK, CHECK WHAT COMES BACK"],
  "teach-portfolio": ["Portfolio", "TEACH · YOUR CHILD'S BEST WORK"],
  "teach-checks": ["Starting checks", "TEACH · WHERE EACH SUBJECT STARTS"],
  "teach-reports": ["Reports", "TEACH · HOURS, GOALS AND PROGRESS"],
};

const state = { learners: [], learner: null, data: null, error: null, period: "week", reportDay: null, subject: "" };
let loadToken = 0;
const refresh = () => window.dispatchEvent(new Event("teach-refresh"));

const loaders = {
  "teach-work": async (learner) => {
    const [work, plans] = await Promise.all([api(`/api/teach/work?learnerId=${learner.id}`), api(`/api/teach/plans?learnerId=${learner.id}`)]);
    return { work: work.work, goals: activeGoals(plans.plans) };
  },
  "teach-portfolio": (learner) => api(`/api/teach/portfolio?learnerId=${learner.id}`),
  "teach-checks": (learner) => api(`/api/teach/checks?learnerId=${learner.id}`),
  "teach-reports": async (learner) => {
    try {
      return await api(`/api/teach/report?learnerId=${learner.id}&period=${state.period}&date=${state.reportDay || todayKey()}`);
    } catch (error) {
      // No plan yet for a term report: show the reason in place of the report.
      if (state.period === "term") return { report: null, reason: error.message, teachers: [] };
      throw error;
    }
  },
};

const activeGoals = (plans) => plans.filter((plan) => plan.status === "active").flatMap((plan) => plan.goals.filter((goal) => goal.status !== "achieved"));

export async function renderRecordsPage(route, { quiet = false } = {}) {
  const [title, subtitle] = titles[route];
  const token = ++loadToken;
  if (!quiet) teachShell(title, subtitle, loading());
  try {
    state.learners = taughtLearners(await loadLearners());
    state.learner = chosenLearner(state.learners);
    state.error = null;
    if (state.learner) state.data = await loaders[route](state.learner);
  } catch (error) {
    state.error = error;
  }
  if (token !== loadToken || currentRoute() !== route) return;
  if (state.error) return teachShell(title, subtitle, errorCard(state.error));
  if (!state.learner) return teachShell(title, subtitle, noTaughtChildren(await loadLearners()));
  teachShell(title, subtitle, views[route]());
  openFromElsewhere(route);
}

// Today and the plan open a modal here through sessionStorage.
function openFromElsewhere(route) {
  if (route !== "teach-work") return;
  if (sessionStorage.getItem("edupilotTeachAssign")) {
    sessionStorage.removeItem("edupilotTeachAssign");
    const goalId = sessionStorage.getItem("edupilotTeachAssignGoal") || "";
    sessionStorage.removeItem("edupilotTeachAssignGoal");
    assignModal(goalId);
  }
  const itemId = sessionStorage.getItem("edupilotTeachCheck");
  if (itemId) {
    sessionStorage.removeItem("edupilotTeachCheck");
    const item = state.data.work.find((work) => work.id === itemId && work.submission?.status === "submitted");
    if (item) checkModal(item);
  }
}

const views = {
  "teach-work": workView,
  "teach-portfolio": portfolioView,
  "teach-checks": checksView,
  "teach-reports": reportsView,
};

const bar = (extra = "") => `<div class="ep-card lh-bar">${learnerPicker(state.learners, state.learner)}${extra}</div>`;

/* ================= Assign & check work ================= */

function workState(item) {
  const status = item.submission?.status;
  if (status === "submitted") return ["Ready to check", "orange"];
  if (status === "graded") return [`Checked${item.submission.score !== null ? ` · ${item.submission.score}/${item.maxScore}` : ""}`, "green"];
  if (status === "needs_revision") return ["Sent back to try again", "purple"];
  return [new Date(item.dueAt) < new Date() ? "Late" : "Not handed in yet", new Date(item.dueAt) < new Date() ? "red" : "slate"];
}

function workRow(item) {
  const [label, tone] = workState(item);
  const ready = item.submission?.status === "submitted";
  return `<li class="ep-card th-work">
    <span class="th-grow"><strong>${escapeHtml(item.title)}</strong>
      <small>Due ${escapeHtml(formatWhen(item.dueAt))} · out of ${item.maxScore}${item.submission?.submittedAt ? ` · handed in ${escapeHtml(formatWhen(item.submission.submittedAt))}` : ""}</small>
      ${item.submission?.feedback && !ready ? `<small class="th-note">${icon("message")}${escapeHtml(item.submission.feedback)}</small>` : ""}</span>
    ${epBadge(label, tone)}
    ${ready ? `<button class="ep-button ep-button-primary" type="button" data-th-check="${item.id}">${icon("clipboard-check")}Check</button>`
      : item.submission ? `<button class="ep-button ep-button-secondary" type="button" data-th-check="${item.id}">${icon("eye")}View</button>` : ""}
  </li>`;
}

function workView() {
  const work = state.data.work;
  const ready = work.filter((item) => item.submission?.status === "submitted");
  const waiting = work.filter((item) => !item.submission || item.submission.status === "needs_revision");
  const checked = work.filter((item) => item.submission?.status === "graded");
  const section = (title, items, empty) => `<h3 class="th-section-title">${title}</h3>${items.length ? `<ul class="th-list th-cards">${items.map(workRow).join("")}</ul>` : `<p class="cl-muted">${empty}</p>`}`;
  return `${hero("send", "Assign & check work", `Set work for ${state.learner.name}, then check it when it's handed in. Checked work goes into the portfolio on its own.`,
    `<button class="ep-button ep-button-primary" type="button" data-th-assign-new>${icon("plus")}Set work</button>`)}
    ${bar()}
    ${work.length ? `${section("Ready to check", ready, "Nothing to check right now.")}
      ${section("Waiting for the child", waiting, "Nothing waiting.")}
      ${section("Checked", checked, "Nothing checked yet.")}`
      : epEmptyState({ title: "No work set yet", text: `Set a worksheet, a writing task or a project for ${state.learner.name}. They see it in their Schoolwork and hand it in there.`, action: `<button class="ep-button ep-button-primary" type="button" data-th-assign-new>${icon("plus")}Set work</button>` })}`;
}

function assignModal(goalId = "") {
  const goal = state.data.goals.find((item) => item.id === goalId) || null;
  const due = addDays(new Date(), 2);
  due.setHours(17, 0, 0, 0);
  setModal(modalFrame("Set work", "TEACH · ASSIGN", `<form class="cl-form" data-th-form="work">
    <label class="ep-field"><span>Title</span><input name="title" maxlength="180" required value="${escapeHtml(goal?.title || "")}" placeholder="For example: Fractions worksheet 2"></label>
    <div class="cl-form-fields">${subjectField(state.learner, goal?.subjectName || "", { required: false })}
      <label class="ep-field"><span>Goal (optional)</span><select name="goalId"><option value="">No goal</option>${state.data.goals.map((item) => `<option value="${item.id}" ${item.id === goalId ? "selected" : ""}>${escapeHtml(item.subjectName)} · ${escapeHtml(item.title)}</option>`).join("")}</select></label></div>
    <label class="ep-field"><span>Instructions</span><textarea name="description" rows="4" maxlength="4000" placeholder="What to do and how to hand it in (a photo of the page is fine)"></textarea></label>
    <div class="cl-form-fields"><label class="ep-field"><span>Due</span><input type="datetime-local" name="dueAt" required value="${localInputValue(due.toISOString())}"></label>
      <label class="ep-field cl-number"><span>Marks out of</span><input type="number" name="maxScore" min="1" max="1000" value="10" required></label></div>
    ${state.learners.length > 1 ? `<fieldset class="th-fieldset"><legend>For</legend><div class="th-checks">${state.learners.map((learner) => `<label class="th-check"><input type="checkbox" name="learner" value="${learner.id}" ${learner.id === state.learner.id ? "checked" : ""}><span>${escapeHtml(learner.name)}</span></label>`).join("")}</div></fieldset>` : ""}
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("send")}Set work</button></div>
  </form>`));
}

function checkModal(item) {
  const submission = item.submission;
  const canCheck = submission.status === "submitted";
  const files = submission.files.length
    ? `<ul class="th-list">${submission.files.map((file) => `<li><a class="th-link" href="/api/schoolwork/submissions/${submission.id}/files/${file.id}" target="_blank" rel="noopener">${icon("download")}${escapeHtml(file.name)}</a></li>`).join("")}</ul>` : "";
  setModal(modalFrame(canCheck ? "Check work" : "Work", item.title.toUpperCase(), `
    <p class="cl-muted">${escapeHtml(item.learner.name)} · handed in ${escapeHtml(formatWhen(submission.submittedAt))}${submission.number > 1 ? ` · try ${submission.number}` : ""}</p>
    ${submission.text ? `<div class="th-pre th-answer">${escapeHtml(submission.text)}</div>` : ""}
    ${files || (submission.text ? "" : '<p class="cl-muted">No answer text or files.</p>')}
    ${canCheck ? `<form class="cl-form" data-th-form="work-check" data-id="${submission.id}">
      <label class="ep-field cl-number"><span>Marks (out of ${item.maxScore})</span><input type="number" name="score" min="0" max="${item.maxScore}"></label>
      <label class="ep-field"><span>Feedback for ${escapeHtml(item.learner.name)}</span><textarea name="feedback" rows="3" maxlength="2000" required placeholder="What was good, what to fix"></textarea></label>
      <div class="cl-form-actions">
        <button class="ep-button ep-button-secondary" type="submit" name="decision" value="needs_revision">${icon("refresh")}Send back to try again</button>
        <button class="ep-button ep-button-primary" type="submit" name="decision" value="graded">${icon("check")}Mark as checked</button></div>
    </form>` : submission.feedback ? `<p><b>Your feedback:</b> ${escapeHtml(submission.feedback)}</p>` : ""}`, { wide: true }));
}

/* ================= Portfolio ================= */

const shownEntries = () => (state.subject ? state.data.entries.filter((entry) => entry.subjectName === state.subject) : state.data.entries);

// Photos go into the file as small copies, up to a total the server accepts.
const photoBudget = 1200000;
const photosPerFile = 40;

async function smallPhoto(file) {
  const image = new Image();
  image.src = `/api/materials/${file.materialId}/file`;
  await image.decode();
  const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL("image/jpeg", 0.72), width: canvas.width, height: canvas.height };
}

registerDownload("teach-portfolio", async () => {
  const entries = shownEntries();
  const { learner } = state;
  const photos = [];
  let used = 0;
  let missing = 0;
  for (const entry of entries) {
    for (const file of entry.files.filter((item) => item.materialId && item.isImage)) {
      const photo = photos.length < photosPerFile && used < photoBudget ? await smallPhoto(file).catch(() => null) : null;
      if (!photo || used + photo.data.length > photoBudget) {
        missing += 1;
        continue;
      }
      used += photo.data.length;
      photos.push({ ...photo, caption: `${entry.title} · ${formatDay(entry.date)}` });
    }
  }
  return {
    title: `Portfolio · ${learner.name}`,
    subtitle: state.subject || "All subjects",
    fileName: `Portfolio - ${learner.name}`,
    meta: [["Learner", learner.name], ["Class", learner.grade || ""], ["Prepared", formatDay(todayKey())]],
    blocks: [
      block.charts(
        chart.donut("Ratings", [["excellent", "good"], ["good", "info"], ["needs_work", "warn"]].map(([rating, tone]) => [ratingInfo[rating][0], entries.filter((entry) => entry.kind !== "work" && entry.rating === rating).length, tone])),
        chart.bars("Work by subject", [...new Set(entries.map((entry) => entry.subjectName || "Other"))].map((subject) => [subject, entries.filter((entry) => (entry.subjectName || "Other") === subject).length]).sort((a, b) => b[1] - a[1]))),
      block.table(["Date", "Subject", "Work", "Result", "Notes", "Files"], entries.map((entry) => [
        formatDay(entry.date), entry.subjectName || "", entry.title,
        entry.kind === "work" ? (entry.score !== null ? `${entry.score}/${entry.maxScore}` : "Checked") : ratingInfo[entry.rating]?.[0] || "",
        [entry.note, entry.goal ? `Goal: ${entry.goal.title}` : "", entry.kind === "work" && entry.reviewer ? `Checked by ${entry.reviewer}` : "", entry.parentComment].filter(Boolean).join("\n"),
        entry.files.map((file) => file.name || file.title).join("\n")]), { primary: true }),
      ...block.section("Photos", photos.length ? { type: "images", items: photos } : null,
        missing ? block.text(`${missing} more photo${missing === 1 ? " is" : "s are"} in the portfolio in EduPilot.`) : null),
    ],
  };
});

function fileLink(file) {
  if (file.materialId) {
    const url = `/api/materials/${file.materialId}/file`;
    return file.isImage
      ? `<a class="th-thumb" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${escapeHtml(file.title || file.name)}" loading="lazy"></a>`
      : `<a class="th-link" href="${url}?download=1">${icon("file")}${escapeHtml(file.name)}</a>`;
  }
  return `<a class="th-link" href="/api/schoolwork/submissions/${file.submissionId}/files/${file.uploadId}" target="_blank" rel="noopener">${icon("file")}${escapeHtml(file.name)}</a>`;
}

function portfolioEntry(entry) {
  const rating = entry.rating ? ratingInfo[entry.rating] : null;
  return `<article class="ep-card th-entry">
    <header class="cl-row"><div class="cl-grow"><p class="cl-eyebrow">${escapeHtml(formatDay(entry.date))}${entry.subjectName ? ` · ${escapeHtml(entry.subjectName)}` : ""}</p><h3>${escapeHtml(entry.title)}</h3></div>
      ${entry.kind === "work" ? epBadge(entry.score !== null ? `Checked work · ${entry.score}/${entry.maxScore}` : "Checked work", "green", "clipboard-check") : rating ? epBadge(rating[0], rating[1], "star") : ""}
      ${entry.kind === "entry" ? `<span class="th-no-print"><button class="ep-icon-button" type="button" data-th-entry-edit="${entry.id}" aria-label="Edit">${icon("pencil")}</button><button class="ep-icon-button" type="button" data-th-entry-delete="${entry.id}" aria-label="Remove">${icon("trash")}</button></span>` : ""}</header>
    ${entry.goal ? `<small class="cl-muted">${icon("target")}${escapeHtml(entry.goal.title)}</small>` : ""}
    ${entry.note ? `<p class="th-pre">${escapeHtml(entry.note)}</p>` : ""}
    ${entry.kind === "work" && entry.reviewer ? `<small class="cl-muted">Checked by ${escapeHtml(entry.reviewer)}</small>` : ""}
    ${entry.parentComment ? `<p class="th-comment">${icon("message")}${escapeHtml(entry.parentComment)}</p>` : ""}
    ${entry.files.length ? `<div class="th-files">${entry.files.map(fileLink).join("")}</div>` : ""}
  </article>`;
}

function portfolioView() {
  const { entries } = state.data;
  const subjects = [...new Set(entries.map((entry) => entry.subjectName).filter(Boolean))];
  if (state.subject && !subjects.includes(state.subject)) state.subject = "";
  const shown = shownEntries();
  return `${hero("award", "Portfolio", `${state.learner.name}'s best work: photos, files and notes, plus every piece of checked work. View it as a PDF or download it.`,
    `<button class="ep-button ep-button-primary" type="button" data-th-entry-new>${icon("plus")}Add work</button>`)}
    ${bar(`<div class="cl-actions">${subjects.length > 1 ? `<label class="lh-learner"><span>${icon("book-open")}Subject</span><select data-th-portfolio-subject><option value="">All subjects</option>${subjects.map((subject) => `<option ${subject === state.subject ? "selected" : ""}>${escapeHtml(subject)}</option>`).join("")}</select></label>` : ""}
      ${entries.length ? `${downloadButton("teach-portfolio")}` : ""}</div>`)}
    <div class="th-print-head"><h2>${escapeHtml(state.learner.name)} · Portfolio</h2><p>${state.learner.grade ? `${escapeHtml(state.learner.grade)} · ` : ""}Printed ${escapeHtml(formatDay(todayKey()))}</p></div>
    ${shown.length ? `<div class="th-portfolio">${shown.map(portfolioEntry).join("")}</div>`
      : epEmptyState({ title: "Nothing in the portfolio yet", text: "Add photos of projects, worksheets or drawings. Work you check in \"Assign & check work\" appears here too.", action: `<button class="ep-button ep-button-primary" type="button" data-th-entry-new>${icon("plus")}Add work</button>` })}`;
}

function entryModal(entry = null) {
  const goals = state.data.goals;
  setModal(modalFrame(entry ? "Edit portfolio entry" : "Add to the portfolio", `TEACH · ${state.learner.name.toUpperCase()}`, `<form class="cl-form" data-th-form="portfolio" data-id="${entry?.id || ""}">
    <label class="ep-field"><span>Title</span><input name="title" maxlength="160" required value="${escapeHtml(entry?.title || "")}" placeholder="For example: Solar system model"></label>
    <div class="cl-form-fields">${subjectField(state.learner, entry?.subjectName || "", { required: false })}
      <label class="ep-field"><span>Date</span><input type="date" name="entryDate" required max="${todayKey()}" value="${entry?.date || todayKey()}"></label></div>
    <div class="cl-form-fields"><label class="ep-field"><span>Goal (optional)</span><select name="goalId"><option value="">No goal</option>${goals.map((goal) => `<option value="${goal.id}" ${goal.id === entry?.goal?.id ? "selected" : ""}>${escapeHtml(goal.subjectName)} · ${escapeHtml(goal.title)}</option>`).join("")}</select></label>
      <label class="ep-field"><span>Your rating (optional)</span><select name="rating"><option value="">No rating</option>${Object.entries(ratingInfo).map(([value, [label]]) => `<option value="${value}" ${value === entry?.rating ? "selected" : ""}>${label}</option>`).join("")}</select></label></div>
    <label class="ep-field"><span>What it is (optional)</span><textarea name="note" rows="2" maxlength="2000">${escapeHtml(entry?.note || "")}</textarea></label>
    <label class="ep-field"><span>Your comment (optional)</span><textarea name="parentComment" rows="2" maxlength="1500" placeholder="What you noticed, how they improved">${escapeHtml(entry?.parentComment || "")}</textarea></label>
    ${entry?.files.length ? `<fieldset class="th-fieldset"><legend>Files</legend><div class="th-checks">${entry.files.map((file) => `<label class="th-check"><input type="checkbox" name="keep" value="${file.materialId}" checked><span>${escapeHtml(file.name)}</span></label>`).join("")}</div><small class="cl-muted">Untick a file to take it off this entry. It stays in My materials.</small></fieldset>` : ""}
    <label class="ep-field"><span>${entry ? "Add files" : "Photos or files"} (optional, up to 10)</span><input type="file" name="files" multiple accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp4,.webm,.mp3,.m4a,.ogg,.wav"></label>
    <p class="cl-muted">Files are saved in your My materials, linked to ${escapeHtml(state.learner.name)}.</p>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}${entry ? "Save" : "Add to portfolio"}</button></div>
  </form>`));
}

async function uploadFile(file) {
  const response = await fetch("/api/materials/files", {
    method: "POST", credentials: "include", body: file,
    headers: { "Content-Type": "application/octet-stream", "x-original-name": encodeURIComponent(file.name) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${file.name}: ${data.error || "The file couldn't be added."}`);
  return data.fileId;
}

async function saveFiles(files, subjectName) {
  const ids = [];
  for (const [index, file] of files.entries()) {
    setStatus(`Sending file ${index + 1} of ${files.length}…`);
    const fileId = await uploadFile(file);
    const title = file.name.replace(/\.[^.]+$/, "").slice(0, 160) || "Portfolio file";
    const material = await api("/api/materials", { method: "POST", body: JSON.stringify({ fileId, title, note: "", learnerId: state.learner.id, subject: subjectName || "", chapterId: null, shareWith: [] }) });
    ids.push(material.id);
  }
  return ids;
}

/* ================= Starting checks ================= */

function checksView() {
  const { checks, quizSubjects } = state.data;
  const latest = new Map();
  for (const check of checks) if (check.status === "done" && !latest.has(check.subjectName)) latest.set(check.subjectName, check);
  const subjects = [...new Set([...quizSubjects.map((subject) => subject.subjectName), ...state.learner.subjects || [], ...latest.keys()])];
  return `${hero("clipboard-check", "Starting checks", `Find where ${state.learner.name} is in each subject before you plan. Send a short quiz from the curriculum, or record a check you did on paper.`,
    `<span class="cl-actions"><button class="ep-button ep-button-primary" type="button" data-th-quiz-new>${icon("send")}Send a quiz</button>
      <button class="ep-button ep-button-secondary" type="button" data-th-offline-new>${icon("pencil")}Record a check</button></span>`)}
    ${bar()}
    ${subjects.length ? `<section class="ep-card"><h4 class="th-subhead">${icon("target")}Where each subject starts</h4><ul class="th-list">${subjects.map((subject) => {
      const check = latest.get(subject);
      return `<li><span class="th-grow"><strong>${escapeHtml(subject)}</strong><small>${check ? `${check.total ? `${check.score} of ${check.total} · ` : ""}${escapeHtml(formatDay(check.checkedOn))}` : "No check yet"}</small></span>${levelBadge(check?.level)}</li>`;
    }).join("")}</ul><p class="cl-muted th-note">${icon("info")}The learning plan's "Suggest weekly pace" uses these levels: below class level starts with a revision week.</p></section>` : ""}
    <h3 class="th-section-title">All checks</h3>
    ${checks.length ? `<ul class="th-list th-cards">${checks.map((check) => `<li class="ep-card"><span class="th-grow"><strong>${escapeHtml(check.subjectName)}</strong>
        <small>${check.mode === "quiz" ? `Quiz · ${check.questionCount} questions` : "Recorded check"} · ${check.status === "waiting" ? `sent ${escapeHtml(formatWhen(check.createdAt))}` : escapeHtml(formatDay(check.checkedOn))}${check.status === "done" && check.total ? ` · ${check.score} of ${check.total}` : ""}</small>
        ${check.note ? `<small>${escapeHtml(check.note)}</small>` : ""}</span>
        ${check.status === "waiting" ? epBadge(`Waiting for ${state.learner.name}`, "orange", "clock") : levelBadge(check.level)}
        <button class="ep-icon-button" type="button" data-th-check-delete="${check.id}" aria-label="Remove check">${icon("trash")}</button></li>`).join("")}</ul>`
      : epEmptyState({ title: "No checks yet", text: "A short check per subject shows whether to revise first or move ahead faster." })}`;
}

function quizModal() {
  const ready = state.data.quizSubjects.filter((subject) => subject.questions >= 3);
  const body = ready.length
    ? `<form class="cl-form" data-th-form="quiz-send">
        <label class="ep-field"><span>Subject</span><select name="subjectId" required>${ready.map((subject) => `<option value="${subject.subjectId}">${escapeHtml(subject.subjectName)} (${subject.questions} questions available)</option>`).join("")}</select></label>
        <label class="ep-field cl-number"><span>Questions</span><input type="number" name="questionCount" min="5" max="20" value="10" required></label>
        <p class="cl-muted">${escapeHtml(state.learner.name)} sees it under "Starting checks" in their menu. The questions come from the approved Practice quizzes of their class's chapters, and the result sets the subject's level.</p>
        <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send quiz</button></div></form>`
    : `<p>${state.data.quizSubjects.length ? `The curriculum library doesn't have enough approved Practice questions for ${escapeHtml(state.learner.name)}'s subjects yet.` : `${escapeHtml(state.learner.name)} has no subjects yet. Choose the class and subjects in Child access first.`} Record a check you did on paper instead.</p>
       <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="button" data-th-offline-new>${icon("pencil")}Record a check</button></div>`;
  setModal(modalFrame("Send a starting quiz", `TEACH · ${state.learner.name.toUpperCase()}`, body));
}

function offlineModal() {
  setModal(modalFrame("Record a starting check", `TEACH · ${state.learner.name.toUpperCase()}`, `<form class="cl-form" data-th-form="check-offline">
    <div class="cl-form-fields">${subjectField(state.learner)}<label class="ep-field"><span>Date</span><input type="date" name="checkedOn" required max="${todayKey()}" value="${todayKey()}"></label></div>
    <div class="cl-form-fields"><label class="ep-field cl-number"><span>Score (optional)</span><input type="number" name="score" min="0" max="1000"></label>
      <label class="ep-field cl-number"><span>Out of</span><input type="number" name="total" min="1" max="1000"></label>
      <label class="ep-field"><span>Level</span><select name="level"><option value="">From the score</option>${Object.entries(levelInfo).map(([value, [label]]) => `<option value="${value}">${label}</option>`).join("")}</select></label></div>
    <label class="ep-field"><span>Note (optional)</span><textarea name="note" rows="2" maxlength="1000" placeholder="For example: reads fluently, unsure of times tables"></textarea></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Save check</button></div>
  </form>`));
}

/* ================= Reports ================= */

const periodLabels = { week: "This week", term: "Term", year: "Last 12 months" };

export function reportDocument(report) {
  const { learner, hours, goals, work, portfolio } = report;
  return {
    title: `${report.label} report · ${learner.name}`,
    subtitle: `${formatDay(report.start)} – ${formatDay(report.end)}`,
    fileName: `Report - ${learner.name} - ${report.label} ${String(report.end).slice(0, 10)}`,
    meta: [["Learner", learner.name], ["Class", [learner.grade, learner.board].filter(Boolean).join(" · ")], ["Plan", report.plan?.title || ""]],
    blocks: [
      block.stats([["Time learning", minutesText(hours.totalMinutes)], ["Learning days", report.schoolDays], ["Goals achieved", goals.total ? `${goals.achieved}/${goals.total}` : "–"],
        [`Checked work (${work.checked} of ${work.assigned})`, work.averagePercent !== null ? `${work.averagePercent}%` : "–"]]),
      block.charts(
        chart.bars("Time by subject", hours.bySubject.map((row) => [row.subject, row.minutes, minutesText(row.minutes)])),
        chart.donut("Goals by status", [["achieved", "good"], ["in_progress", "info"], ["not_started", "neutral"]].map(([status, tone]) => [goalStatusInfo[status][0], goals.list.filter((goal) => (goalStatusInfo[goal.status] ? goal.status : "not_started") === status).length, tone]))),
      ...block.section("Time by subject", block.table(["Subject", "Time", "Minutes"], hours.bySubject.map((row) => [row.subject, minutesText(row.minutes), row.minutes]))),
      report.skipped ? block.text(`${report.skipped} lesson${report.skipped === 1 ? "" : "s"} skipped.`) : null,
      ...block.section("Goals", block.table(["Subject", "Goal", "Target date", "Status"], goals.list.map((goal) => [goal.subjectName, goal.title, goal.targetDate ? formatDay(goal.targetDate) : "", (goalStatusInfo[goal.status] || goalStatusInfo.not_started)[0]]))),
      ...block.section("Starting level and now", block.table(["Subject", "First check", "First level", "Latest check", "Level now"], report.checks.map((check) => [
        check.subjectName, formatDay(check.first.day), levelInfo[check.first.level]?.[0] || "", formatDay(check.latest.day), levelInfo[check.latest.level]?.[0] || ""]))),
      ...block.section(`Portfolio highlights · ${portfolio.count}`, block.table(["Date", "Subject", "Work", "Rating"], portfolio.highlights.map((item) => [formatDay(item.day), item.subjectName || "", item.title, ratingInfo[item.rating]?.[0] || ""]))),
    ],
    footer: `Made by EduPilot from the family's own records on ${formatWhen(report.generatedAt)}. It is a record of home learning, not an official certificate.`,
  };
}

registerDownload("teach-report", () => reportDocument(state.data.report));

export function renderReportBody(report) {
  const range = `${formatDay(report.start)} – ${formatDay(report.end)}`;
  const goalPercent = report.goals.total ? Math.round((report.goals.achieved / report.goals.total) * 100) : null;
  return `<div class="th-report">
    <header class="th-report-head"><div><p class="cl-eyebrow">${escapeHtml(report.label)} · ${escapeHtml(range)}</p><h3>${escapeHtml(report.learner.name)}</h3>
      <small class="cl-muted">${[report.learner.grade, report.learner.board, report.plan ? `Plan: ${report.plan.title}` : ""].filter(Boolean).map(escapeHtml).join(" · ")}</small></div></header>
    <div class="ep-stats th-report-stats">
      ${epStat({ value: minutesText(report.hours.totalMinutes), label: "Time learning", iconName: "clock", tone: "blue" })}
      ${epStat({ value: String(report.schoolDays), label: "Learning days", iconName: "calendar-check", tone: "teal" })}
      ${epStat({ value: report.goals.total ? `${report.goals.achieved}/${report.goals.total}` : "–", label: "Goals achieved", iconName: "target", tone: "green" })}
      ${epStat({ value: report.work.averagePercent !== null ? `${report.work.averagePercent}%` : "–", label: `Checked work (${report.work.checked} of ${report.work.assigned})`, iconName: "clipboard-check", tone: "orange" })}
    </div>
    <div class="th-report-grid">
      <section><h4 class="th-subhead">${icon("clock")}Time by subject</h4>
        ${report.hours.bySubject.length ? `<ul class="th-bars">${report.hours.bySubject.map((row) => `<li><span>${escapeHtml(row.subject)}</span><span class="th-bar"><i style="width:${Math.max(4, Math.round((row.minutes / report.hours.bySubject[0].minutes) * 100))}%"></i></span><strong>${minutesText(row.minutes)}</strong></li>`).join("")}</ul>` : '<p class="cl-muted">No lessons or activities logged.</p>'}
        ${report.skipped ? `<small class="cl-muted">${report.skipped} lesson${report.skipped === 1 ? "" : "s"} skipped.</small>` : ""}</section>
      <section><h4 class="th-subhead">${icon("target")}Goals${goalPercent !== null ? ` · ${goalPercent}%` : ""}</h4>
        ${report.goals.list.length ? `<ul class="th-list">${report.goals.list.map((goal) => `<li><span class="th-grow"><strong>${escapeHtml(goal.title)}</strong><small>${escapeHtml(goal.subjectName)}${goal.targetDate ? ` · by ${escapeHtml(formatDay(goal.targetDate))}` : ""}</small></span>${goalBadge(goal.status)}</li>`).join("")}</ul>` : '<p class="cl-muted">No plan goals in this period.</p>'}</section>
      <section><h4 class="th-subhead">${icon("chart")}Starting level and now</h4>
        ${report.checks.length ? `<ul class="th-list">${report.checks.map((check) => `<li><span class="th-grow"><strong>${escapeHtml(check.subjectName)}</strong><small>First: ${escapeHtml(levelInfo[check.first.level]?.[0] || "–")} (${escapeHtml(formatDay(check.first.day))})${check.latest.day !== check.first.day ? ` · Latest: ${escapeHtml(formatDay(check.latest.day))}` : ""}</small></span>${levelBadge(check.latest.level)}</li>`).join("")}</ul>` : '<p class="cl-muted">No starting checks yet.</p>'}</section>
      <section><h4 class="th-subhead">${icon("award")}Portfolio highlights · ${report.portfolio.count}</h4>
        ${report.portfolio.highlights.length ? `<ul class="th-list">${report.portfolio.highlights.map((item) => `<li><span class="th-grow"><strong>${escapeHtml(item.title)}</strong><small>${[item.subjectName, formatDay(item.day)].filter(Boolean).map(escapeHtml).join(" · ")}</small></span>${item.rating ? epBadge(ratingInfo[item.rating][0], ratingInfo[item.rating][1]) : ""}</li>`).join("")}</ul>` : '<p class="cl-muted">No portfolio entries in this period.</p>'}</section>
    </div>
    <p class="cl-muted th-report-foot">Made by EduPilot from the family's own records on ${escapeHtml(formatWhen(report.generatedAt))}. It is a record of home learning, not an official certificate.</p>
  </div>`;
}

function reportsView() {
  const { report, reason, teachers } = state.data;
  const day = state.reportDay || todayKey();
  return `${hero("chart", "Reports", `Hours, goals, starting levels and best work for ${state.learner.name}. Download it, or share it with a connected teacher.`)}
    ${bar(`<div class="cl-actions th-no-print">
      <div class="lh-tabs" role="group" aria-label="Report period">${Object.entries(periodLabels).map(([value, label]) => `<button type="button" class="lh-tab ${value === state.period ? "is-active" : ""}" aria-pressed="${value === state.period}" data-th-period="${value}">${label}</button>`).join("")}</div>
      ${state.period === "week" ? `<label class="lh-learner"><span>${icon("calendar")}Week of</span><input type="date" value="${day}" max="${dayKey(addDays(new Date(), 6))}" data-th-report-day></label>` : ""}
      ${report ? `${downloadButton("teach-report")}
        <button class="ep-button ep-button-secondary" type="button" data-th-report-share ${teachers.length ? "" : "disabled title=\"Connect a teacher first\""}>${icon("users")}Share with a teacher</button>` : ""}</div>`)}
    ${report ? `<section class="ep-card th-report-card">${renderReportBody(report)}</section>`
      : epEmptyState({ title: "No term report yet", text: reason || "Make a learning plan with term dates first.", action: `<a class="ep-button ep-button-primary" href="#teach-plan">${icon("target")}Open Learning plan</a>` })}`;
}

function shareModal() {
  const { teachers } = state.data;
  setModal(modalFrame("Share the report", `TEACH · ${periodLabels[state.period].toUpperCase()}`, `<form class="cl-form" data-th-form="report-share">
    <label class="ep-field"><span>Teacher</span><select name="teacherId" required>${teachers.map((teacher) => `<option value="${teacher.id}">${escapeHtml(teacher.name)}</option>`).join("")}</select></label>
    <p class="cl-muted">They get a copy of this report as it is now, under "Shared by families".</p>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("send")}Share</button></div>
  </form>`));
}

/* ================= events ================= */

const findEntry = (id) => state.data?.entries?.find((entry) => entry.kind === "entry" && entry.id === id);

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button, a");
  if (!target || !recordRoutes.has(currentRoute())) return;
  const data = target.dataset;
  if ("thAssignNew" in data) return assignModal();
  if (data.thCheck) {
    const item = state.data.work.find((work) => work.id === data.thCheck);
    if (item?.submission) checkModal(item);
    return;
  }
  if ("thEntryNew" in data) return entryModal();
  if (data.thEntryEdit) return entryModal(findEntry(data.thEntryEdit));
  if (data.thEntryDelete) {
    const entry = findEntry(data.thEntryDelete);
    if (!entry || !window.confirm(`Remove "${entry.title}" from the portfolio? Its files stay in My materials.`)) return;
    try {
      toast((await api(`/api/teach/portfolio/${entry.id}`, { method: "DELETE" })).message);
      refresh();
    } catch (error) { toast(error.message); }
    return;
  }
  if ("thQuizNew" in data) return quizModal();
  if ("thOfflineNew" in data) return offlineModal();
  if (data.thCheckDelete) {
    if (!window.confirm("Remove this starting check?")) return;
    try {
      toast((await api(`/api/teach/checks/${data.thCheckDelete}`, { method: "DELETE" })).message);
      refresh();
    } catch (error) { toast(error.message); }
    return;
  }
  if (data.thPeriod) {
    state.period = data.thPeriod;
    return refresh();
  }
  if ("thReportShare" in data) return shareModal();
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!recordRoutes.has(currentRoute())) return;
  if (target.matches("[data-th-portfolio-subject]")) {
    state.subject = target.value;
    return refresh();
  }
  if (target.matches("[data-th-report-day]") && target.value) {
    state.reportDay = target.value;
    refresh();
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-th-form]");
  if (!form) return;
  const kind = form.dataset.thForm;
  if (!["work", "work-check", "portfolio", "quiz-send", "check-offline", "report-share"].includes(kind)) return;
  event.preventDefault();
  const button = event.submitter || form.querySelector("[type=submit]");
  const body = formObject(form);
  await busy(button, async () => {
    try {
      let message = "";
      if (kind === "work") {
        const picked = new FormData(form).getAll("learner").map(Number);
        const learnerIds = state.learners.length > 1 ? picked : [state.learner.id];
        if (!learnerIds.length) return setStatus("Choose at least one child.");
        const due = new Date(body.dueAt);
        if (Number.isNaN(due.getTime())) return setStatus("Choose the due date.");
        message = (await api("/api/teach/work", { method: "POST", body: JSON.stringify({
          title: body.title, subjectName: body.subjectName || "", description: body.description || "", dueAt: due.toISOString(),
          maxScore: Number(body.maxScore), learnerIds, goalId: body.goalId || null,
        }) })).message;
      } else if (kind === "work-check") {
        const decision = event.submitter?.value || "graded";
        message = (await api(`/api/schoolwork/submissions/${form.dataset.id}/review`, { method: "POST", body: JSON.stringify({ decision, feedback: body.feedback, score: body.score === "" ? undefined : Number(body.score) }) })).message
          || (decision === "graded" ? "Work checked." : "Sent back to try again.");
      } else if (kind === "portfolio") {
        const files = [...form.querySelector("input[type=file]").files];
        const entry = form.dataset.id ? findEntry(form.dataset.id) : null;
        const keep = entry ? new FormData(form).getAll("keep") : [];
        if (keep.length + files.length > 10) return setStatus("Attach up to 10 files.");
        const added = files.length ? await saveFiles(files, body.subjectName) : [];
        setStatus("Saving…");
        const values = {
          title: body.title, subjectName: body.subjectName || "", entryDate: body.entryDate, goalId: body.goalId || null,
          note: body.note || "", rating: body.rating || null, parentComment: body.parentComment || "", materialIds: [...keep, ...added],
        };
        message = entry
          ? (await api(`/api/teach/portfolio/${entry.id}`, { method: "PATCH", body: JSON.stringify(values) })).message
          : (await api("/api/teach/portfolio", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, ...values }) })).message;
      } else if (kind === "quiz-send") {
        message = (await api("/api/teach/checks/quiz", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, subjectId: body.subjectId, questionCount: Number(body.questionCount) }) })).message;
      } else if (kind === "check-offline") {
        if ((body.score === "") !== (body.total === "")) return setStatus("Fill in both the score and the total, or neither.");
        message = (await api("/api/teach/checks/offline", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, subjectName: body.subjectName, checkedOn: body.checkedOn, score: body.score, total: body.total, level: body.level, note: body.note || "" }) })).message;
      } else if (kind === "report-share") {
        message = (await api("/api/teach/report/share", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, teacherId: Number(body.teacherId), period: state.period, date: state.reportDay || todayKey() }) })).message;
      }
      closeModal();
      if (message) toast(message);
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  });
});
