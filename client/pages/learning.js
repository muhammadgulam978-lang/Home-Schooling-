// Curriculum Phases 3, 5 and 6 for learners, parents and teachers:
//   learn-subject   a subject's chapters with their status
//   learn-chapter   one chapter: Book · Learn · Practice · From my teacher
//   learning-week   one weekly calendar per learner (lessons, study plans, homework, live classes)
//   learning-map    syllabus map: chapter and objective status per subject
//   learning-report monthly or term report, with download
// Server: curriculum-learning-routes.js. Styles: client/styles/learning.css.
import { icon, escapeHtml, classText } from "../utils.js";
import { epBadge, epEmptyState, epLoadingState, epPage, epStat, epNotice } from "../components/ui-kit.js";
import {
  api, toast, currentRoute, role, loadLearners, chosenLearnerId, chooseLearner, learnerQuery, learnerSwitch,
  chapterBadge, chapterStatusInfo, chapterStatusOrder, objectiveBadge, lessonTypeLabels, planBadge,
  dayKey, weekStart, parseDay, addDays, formatWhen, formatDay, openChapter, openSubject, openPlan, openPlanEditor, errorCard,
} from "../components/learning-common.js";
import { addMaterialFor } from "./materials.js";
import { registerDownload, downloadButton, block, chart, tally } from "../components/document-download.js";

export const learningRoutes = new Set(["learn-subject", "learn-chapter", "learning-week", "learning-map", "learning-report"]);

const state = {
  week: null,
  reportPeriod: "month",
  reportMonth: dayKey(new Date()).slice(0, 7),
  chapterTab: "book",
  chapterId: null,
  bookId: null,
  quiz: null,
  data: null,
  learnerId: null,
};

const titles = {
  "learning-week": () => [role() === "student" ? "My week" : "Learning week", "LESSONS · STUDY PLANS · HOMEWORK · LIVE CLASSES"],
  "learning-map": () => [role() === "student" ? "My syllabus" : "Syllabus map", "CHAPTERS · OBJECTIVES · PROGRESS"],
  "learning-report": () => ["Progress report", "MONTH OR TERM · VIEW AND DOWNLOAD"],
  "learn-subject": () => ["Subject", "CHAPTERS · NOTES · PRACTICE"],
  "learn-chapter": () => ["Chapter", "BOOK · LEARN · PRACTICE · FROM MY TEACHER"],
};

function shell(route, content, title) {
  const [defaultTitle, subtitle] = titles[route]();
  document.querySelector("#app").innerHTML = window.appShared.renderShell(epPage(`<div class="lh-page">${content}</div>`), title || defaultTitle, subtitle);
}

function hubTabs(route, learners, learnerId) {
  const tabs = role() === "student"
    ? [["learning-week", "My week", "calendar"], ["my-subjects", "My subjects", "book-open"], ["learning-map", "My syllabus", "layers"]]
    : [["learning-week", "Week", "calendar"], ["learning-map", "Syllabus map", "layers"], ["learning-report", "Report", "file-chart-column"]];
  return `<nav class="lh-bar ep-card" aria-label="Learning pages">
    <div class="lh-tabs">${tabs.map(([href, label, iconName]) => `<a class="lh-tab ${href === route ? "is-active" : ""}" href="#${href}" ${href === route ? 'aria-current="page"' : ""}>${icon(iconName)}${label}</a>`).join("")}</div>
    ${learnerSwitch(learners, learnerId)}
  </nav>`;
}

function noLearner() {
  return role() === "parent"
    ? epEmptyState({ title: "No child linked yet", text: "Add your child in Child access to see their week and progress.", action: '<a class="ep-button ep-button-primary" href="#family-setup">Open Child access</a>' })
    : epEmptyState({ title: "No learners yet", text: "Learners appear here once you accept their request to connect.", action: '<a class="ep-button ep-button-primary" href="#teacher-requests">Open Requests</a>' });
}

async function learnerSetup() {
  const learners = await loadLearners();
  state.learnerId = chosenLearnerId(learners);
  return { learners, learnerId: state.learnerId };
}

/* ================= Week (Phase 5) ================= */

const kindInfo = {
  lesson: ["Lesson", "blue", "presentation"],
  live: ["Live class", "pink", "video"],
  homework: ["Homework", "orange", "clipboard"],
  study: ["Study plan", "teal", "book-open"],
  self: ["My study", "purple", "target"],
};

function itemDay(item) {
  return item.at ? dayKey(new Date(item.at)) : item.day;
}

function goalsLine(plan) {
  const own = plan.learners?.[0];
  if (plan.status !== "taught" || !plan.objectives?.length || !own) return "";
  const met = Object.values(own.results || {}).filter((status) => status === "met").length;
  return `${role() === "student" ? "You" : escapeHtml(own.name.split(" ")[0])} met ${met} of ${plan.objectives.length} goal${plan.objectives.length === 1 ? "" : "s"}`;
}

function weekItem(item) {
  const [label, tone, iconName] = kindInfo[item.kind];
  const time = item.at ? formatWhen(item.at, { withDay: false }) : item.minutes ? `${item.minutes} min` : "";
  const status = item.kind === "lesson" ? planBadge(item.status)
    : item.status === "completed" || item.status === "graded" || item.status === "submitted" ? epBadge(item.status === "graded" ? "Marked" : item.status === "submitted" ? "Handed in" : "Done", "green")
      : "";
  return `<button class="lw-item ep-tone-${tone} ${item.status === "missed" ? "is-missed" : ""}" type="button" data-lw-open="${item.kind}" data-id="${escapeHtml(item.id)}">
    <span class="lw-item-top">${icon(iconName)}<span>${label}</span>${time ? `<time>${escapeHtml(time)}</time>` : ""}</span>
    <strong>${escapeHtml(item.title)}</strong>
    ${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}
    ${item.kind === "lesson" && goalsLine(item.plan) ? `<small class="lw-goals">${icon("target")}${goalsLine(item.plan)}</small>` : ""}
    ${status}
  </button>`;
}

function todayCards(items) {
  const today = dayKey(new Date());
  const lessons = items.filter((item) => itemDay(item) === today && ["lesson", "live", "homework"].includes(item.kind));
  if (!lessons.length) return "";
  return `<section class="lw-today" aria-label="Today">
    <h2 class="lw-heading">${icon("sparkles")}Today</h2>
    <div class="lw-today-grid">${lessons.map((item) => {
      const [label, tone, iconName] = kindInfo[item.kind];
      const plan = item.plan;
      return `<article class="ep-card lw-today-card ep-tone-${tone}">
        <span class="lw-today-icon">${icon(iconName)}</span>
        <div class="lw-today-copy"><small>${label}${item.at ? ` · ${escapeHtml(formatWhen(item.at, { withDay: false }))}` : ""}</small>
          <strong>${escapeHtml(item.title)}</strong>
          ${plan?.chapter ? `<span>${escapeHtml(plan.chapter.subject.name)} · Chapter ${plan.chapter.number}: ${escapeHtml(plan.chapter.title)}</span>` : item.detail ? `<span>${escapeHtml(item.detail)}</span>` : ""}
          ${plan && goalsLine(plan) ? `<span class="lw-goals">${icon("target")}${goalsLine(plan)}</span>` : ""}
          ${plan && plan.status !== "scheduled" ? planBadge(plan.status) : ""}
        </div>
        <button class="ep-button ep-button-secondary" type="button" data-lw-open="${item.kind}" data-id="${escapeHtml(item.id)}">${item.kind === "lesson" ? "Open lesson" : item.kind === "live" ? "Open class" : "Open homework"}</button>
      </article>`;
    }).join("")}</div>
  </section>`;
}

function renderWeek(data, learners, learnerId) {
  const start = parseDay(data.start);
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const today = dayKey(new Date());
  const thisWeek = dayKey(weekStart()) === data.start;
  const sorted = [...data.items].sort((a, b) => (a.at ? new Date(a.at).getTime() : 0) - (b.at ? new Date(b.at).getTime() : 0));
  const missed = data.items.filter((item) => item.kind === "lesson" && item.status === "missed").length;
  const counts = Object.fromEntries(Object.keys(kindInfo).map((kind) => [kind, data.items.filter((item) => item.kind === kind).length]));
  return `${hubTabs("learning-week", learners, learnerId)}
    <section class="ep-card lw-head">
      <div class="lw-range">
        <button class="ep-icon-button" type="button" data-lw-week="prev" aria-label="Previous week">${icon("chevron")}</button>
        <div><p class="lh-kicker">${escapeHtml(data.learner.name)}</p><h2>${escapeHtml(formatDay(days[0], { day: "numeric", month: "short" }))} – ${escapeHtml(formatDay(days[6], { day: "numeric", month: "short", year: "numeric" }))}</h2></div>
        <button class="ep-icon-button lw-next" type="button" data-lw-week="next" aria-label="Next week">${icon("chevron")}</button>
        ${thisWeek ? "" : `<button class="ep-button ep-button-quiet" type="button" data-lw-week="today">This week</button>`}
      </div>
      <ul class="lw-legend">${Object.entries(kindInfo).map(([kind, [label, tone, iconName]]) => `<li class="ep-tone-${tone}">${icon(iconName)}${label}<b>${counts[kind]}</b></li>`).join("")}</ul>
      ${role() !== "student" ? `<div class="lw-actions"><button class="ep-button ep-button-primary" type="button" data-lw-plan>${icon("plus")}Plan a lesson</button></div>` : ""}
    </section>
    ${missed ? epNotice(`${missed} lesson${missed === 1 ? "" : "s"} need${missed === 1 ? "s" : ""} rescheduling`, "These lessons weren't marked as taught. The teacher has been told.", { iconName: "triangle-alert", tone: "orange" }) : ""}
    ${thisWeek ? todayCards(sorted) : ""}
    <div class="lw-grid">${days.map((day) => {
      const key = dayKey(day);
      const own = sorted.filter((item) => itemDay(item) === key);
      return `<section class="lw-day ${key === today ? "is-today" : ""}" aria-label="${escapeHtml(formatDay(day, { weekday: "long", day: "numeric", month: "long" }))}">
        <header><span>${escapeHtml(formatDay(day, { weekday: "short" }))}</span><strong>${day.getDate()}</strong></header>
        ${own.length ? own.map(weekItem).join("") : '<p class="lw-free">Free</p>'}
      </section>`;
    }).join("")}</div>`;
}

async function showWeek({ quiet = false } = {}) {
  const route = "learning-week";
  if (!quiet) shell(route, epLoadingState("Loading the week…"));
  try {
    const { learners, learnerId } = await learnerSetup();
    if (!learnerId) return shell(route, noLearner());
    state.week ||= dayKey(weekStart());
    const query = [learnerQuery(learnerId), `start=${state.week}`].filter(Boolean).join("&");
    const data = await api(`/api/learning/week?${query}`);
    if (currentRoute() !== route) return;
    state.data = data;
    shell(route, renderWeek(data, learners, learnerId));
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Week unavailable", error));
  }
}

/* ================= Syllabus map (Phase 6) ================= */

function statusBar(counts, total) {
  if (!total) return "";
  return `<div class="lm-bar" role="img" aria-label="${chapterStatusOrder.map((status) => `${counts[status]} ${chapterStatusInfo[status][0].toLowerCase()}`).join(", ")}">
    ${[...chapterStatusOrder].reverse().map((status) => counts[status] ? `<i class="ep-tone-${chapterStatusInfo[status][1]}" style="flex:${counts[status]}"></i>` : "").join("")}
  </div>
  <ul class="lm-key">${[...chapterStatusOrder].reverse().filter((status) => counts[status]).map((status) => `<li><span class="lm-swatch ep-tone-${chapterStatusInfo[status][1]}"></span>${chapterStatusInfo[status][0]} <b>${counts[status]}</b></li>`).join("")}</ul>`;
}

// "A course is available" for this subject: the child opens it, a parent enrols the child.
function courseStrip(subject) {
  if (!subject.course) return "";
  const { course } = subject;
  const action = course.enrolled
    ? (role() === "student" ? `<button class="ep-button ep-button-secondary cl-small" type="button" data-lm-course="${escapeHtml(course.id)}">Continue ${icon("arrow")}</button>` : epBadge("Enrolled", "green", "circle-check"))
    : role() === "student" ? `<button class="ep-button ep-button-secondary cl-small" type="button" data-lm-course="${escapeHtml(course.id)}">Open course ${icon("arrow")}</button>`
      : role() === "parent" ? `<button class="ep-button ep-button-secondary cl-small" type="button" data-lm-enrol="${escapeHtml(course.id)}">${icon("plus")}Enrol</button>` : "";
  return `<div class="lm-course">${icon("graduation-cap")}<span class="lm-course-text"><strong>${course.enrolled ? "Enrolled course" : "A course is available"}</strong><small>${escapeHtml(course.title)}</small></span>${action}</div>`;
}

function mapSubject(subject, canPlan) {
  const total = subject.chapters.length;
  const next = subject.chapters.find((chapter) => ["not_started", "in_progress"].includes(chapter.status));
  return `<article class="ep-card lm-subject">
    <header class="lm-subject-head">
      <div class="lm-subject-copy"><h3>${escapeHtml(subject.name)}</h3>
        <small>${subject.book ? `${escapeHtml(subject.book.title)}${subject.book.medium ? ` · ${escapeHtml(subject.book.medium)} medium` : ""}` : "No textbook listed yet"}</small></div>
      ${total ? `<span class="lm-score"><strong>${subject.counts.mastered}</strong>/${total} mastered</span>` : ""}
      ${canPlan && next ? `<button class="ep-button ep-button-secondary cl-small" type="button" data-lm-plan="${next.id}" data-subject="${subject.id}">${icon("plus")}Plan next chapter</button>` : ""}
    </header>
    ${courseStrip(subject)}
    ${statusBar(subject.counts, total)}
    ${total ? `<ol class="lm-chapters">${subject.chapters.map((chapter) => {
      const goals = chapter.objectives.length;
      const met = chapter.objectives.filter((item) => item.status === "met").length;
      return `<li><details class="lm-chapter">
        <summary><span class="lm-no">${chapter.number}</span><span class="lm-title">${escapeHtml(chapter.title)}</span>
          ${goals ? `<span class="lm-goals">${met}/${goals} goals</span>` : ""}${chapterBadge(chapter.status)}</summary>
        <div class="lm-chapter-body">
          ${goals ? `<ul class="lm-objectives">${chapter.objectives.map((item) => `<li>${item.code ? `<span class="cl-code">${escapeHtml(item.code)}</span>` : ""}<span>${escapeHtml(item.text)}</span>${objectiveBadge(item.status)}</li>`).join("")}</ul>` : '<p class="cl-muted">No learning objectives listed for this chapter yet.</p>'}
          <div class="lm-chapter-actions">
            <button class="ep-button ep-button-secondary cl-small" type="button" data-lm-open="${chapter.id}" data-subject="${subject.id}">${icon("book-open")}Open chapter</button>
            ${canPlan ? `<button class="ep-button ep-button-quiet cl-small" type="button" data-lm-plan="${chapter.id}" data-subject="${subject.id}">${icon("plus")}Plan this chapter</button>` : ""}
          </div>
        </div>
      </details></li>`;
    }).join("")}</ol>` : '<p class="cl-muted lm-empty">Chapters for this book are being added to the library.</p>'}
  </article>`;
}

// Subjects the family typed that aren't linked to the curriculum library yet.
function unlinkedPanel(data) {
  const names = data.unlinked || [];
  if (!names.length) return "";
  const parent = role() === "parent";
  const canLink = parent && data.academic.libraryClass;
  const why = !data.academic.libraryClass
    ? "This board or class isn't in the curriculum library yet, so these subjects have no chapters here."
    : parent ? "Link each one to a library subject in Child access to see its chapters here."
      : role() === "student" ? "Ask your parent to link these in Child access. Their chapters then appear here."
        : "The family can link these in Child access. Their chapters then appear here.";
  return `<section class="ep-card lm-unlinked">
    <header class="lm-unlinked-head"><span class="lm-unlinked-icon">${icon("info")}</span>
      <div><h3>Not linked to the library</h3><p>${why}</p></div>
      ${canLink ? '<a class="ep-button ep-button-secondary cl-small" href="#family-setup">Link in Child access</a>' : ""}</header>
    <ul class="lm-unlinked-list">${names.map((name) => `<li><span>${escapeHtml(name)}</span><span class="ep-badge ep-tone-orange">Not in library</span></li>`).join("")}</ul>
  </section>`;
}

function renderMap(data, learners, learnerId) {
  const all = data.subjects.flatMap((subject) => subject.chapters);
  const count = (status) => all.filter((chapter) => chapter.status === status).length;
  const canPlan = role() !== "student";
  const head = `<section class="ep-card lh-hero"><span class="lh-hero-icon">${icon("layers")}</span>
    <div><p class="lh-kicker">${escapeHtml(data.learner.name)}</p><h2>${escapeHtml(classText(data.academic.grade) || "Class not set")}</h2>
    <p>${escapeHtml([data.academic.board, data.academic.medium && `${data.academic.medium} medium`, data.academic.group].filter(Boolean).join(" · "))}</p></div></section>`;
  if (!data.subjects.length && data.unlinked?.length) return `${hubTabs("learning-map", learners, learnerId)}${head}${unlinkedPanel(data)}`;
  if (!data.subjects.length) {
    return `${hubTabs("learning-map", learners, learnerId)}${head}${epEmptyState({
      title: "No library subjects chosen",
      text: role() === "parent" ? "Choose this child's class and subjects in Child access to see the syllabus map." : "The syllabus map appears once the learner's class and subjects are chosen from the library.",
      action: role() === "parent" ? '<a class="ep-button ep-button-primary" href="#family-setup">Open Child access</a>' : "",
    })}`;
  }
  return `${hubTabs("learning-map", learners, learnerId)}${head}
    <div class="ep-grid ep-stats lh-stats">
      ${epStat({ value: String(all.length), label: "Chapters", iconName: "book-open", tone: "blue" })}
      ${epStat({ value: String(count("taught") + count("practised") + count("mastered")), label: "Taught or practised", iconName: "presentation", tone: "teal" })}
      ${epStat({ value: String(count("mastered")), label: "Mastered", iconName: "award", tone: "green" })}
      ${epStat({ value: String(count("not_started")), label: "Not started", iconName: "circle-dot", tone: "slate" })}
    </div>
    <div class="lm-grid">${data.subjects.map((subject) => mapSubject(subject, canPlan)).join("")}</div>
    ${unlinkedPanel(data)}
    <p class="ep-caption">A chapter is mastered when Practice scores reach 80% or all its objectives are met. Teachers mark objectives when they mark a lesson as taught.</p>`;
}

async function showMap({ quiet = false } = {}) {
  const route = "learning-map";
  if (!quiet) shell(route, epLoadingState("Loading the syllabus map…"));
  try {
    const { learners, learnerId } = await learnerSetup();
    if (!learnerId) return shell(route, noLearner());
    const data = await api(`/api/progress/syllabus-map?${learnerQuery(learnerId) || `learnerId=${learnerId}`}`);
    if (currentRoute() !== route) return;
    shell(route, renderMap(data, learners, learnerId));
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Syllabus map unavailable", error));
  }
}

/* ================= Report (Phase 6) ================= */

const objectiveWords = { met: "Met", partly: "Partly", not_yet: "Not yet" };

function reportDocument(data) {
  const { summary, learner, academic } = data;
  const results = tally(data.objectives, (row) => row.status);
  return {
    title: `Progress report · ${learner.name}`,
    subtitle: data.period.label,
    fileName: `Progress report - ${learner.name} - ${data.period.label}`,
    meta: [["Learner", learner.name], ["Class", [classText(academic.grade), academic.board, academic.medium && `${academic.medium} medium`].filter(Boolean).join(" · ")],
      ["Prepared", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })]],
    blocks: [
      block.stats([["Chapters covered", summary.chaptersCovered], ["Lessons taught", summary.lessonsTaught], ["Lessons attended", summary.attended], ["Objectives met", summary.objectivesMet],
        ["Still working on", summary.objectivesWorking], ["Practice average", summary.practiceAverage === null ? "–" : `${summary.practiceAverage}%`]]),
      summary.lessonsMissed ? block.text(`${summary.lessonsMissed} planned lesson${summary.lessonsMissed === 1 ? " was" : "s were"} not taught this period.`) : null,
      block.charts(
        chart.stacked("Syllabus so far (chapters)", [["Mastered", "good"], ["Practised", "info"], ["Taught", "warn"], ["Not started", "neutral"]],
          data.subjects.map((subject) => [subject.name, [subject.counts.mastered, subject.counts.practised, subject.counts.taught, subject.counts.not_started]])),
        chart.donut("Learning objectives", [["Met", results.met, "good"], ["Partly", results.partly, "warn"], ["Not yet", results.not_yet, "bad"]]),
        chart.bars("Practice average", data.practice.map((row) => [row.subject, row.average, `${row.average}%`]), { max: 100 })),
      ...block.section("Syllabus so far", block.table(["Subject", "Chapters", "Mastered", "Practised", "Taught", "Not started"], data.subjects.map((subject) => [subject.name, subject.total, subject.counts.mastered, subject.counts.practised, subject.counts.taught, subject.counts.not_started]))),
      ...block.section("Chapters covered this period", block.table(["Subject", "Chapter", "Title"], data.chapters.map((chapter) => [chapter.subject, chapter.number, chapter.title]))),
      ...block.section("Practice", block.table(["Subject", "Quizzes taken", "Average score"], data.practice.map((row) => [row.subject, row.attempts, `${row.average}%`]))),
      ...block.section("Learning objectives", block.table(["Subject", "Objective", "Result"], data.objectives.map((row) => [row.subject, [row.code, row.text].filter(Boolean).join(" "), objectiveWords[row.status]]))),
      ...block.section("Notes from teachers", block.table(["Date", "Lesson", "Teacher", "Note"], data.teacherNotes.map((note) => [note.date ? new Date(note.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "", note.title, note.author || "", note.note]))),
    ],
    footer: "EduPilot · Learn and Practice content is written by EduPilot, not copied from textbooks.",
  };
}

function renderReport(data, learners, learnerId) {
  const summary = data.summary;
  const table = (head, rows) => `<table class="ep-table lr-table"><thead><tr>${head.map((cell) => `<th scope="col">${cell}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  return `${hubTabs("learning-report", learners, learnerId)}
    <section class="ep-card lr-controls">
      <div class="cl-tabs" role="group" aria-label="Report period">
        <button type="button" class="${state.reportPeriod === "month" ? "is-active" : ""}" data-lr-period="month">Month</button>
        <button type="button" class="${state.reportPeriod === "term" ? "is-active" : ""}" data-lr-period="term">Term</button>
      </div>
      <label class="ep-field lr-month"><span>${state.reportPeriod === "term" ? "Any month in the term" : "Month"}</span><input type="month" value="${state.reportMonth}" data-lr-month></label>
      ${downloadButton("learning-report", { tone: "primary" })}
    </section>
    <article class="ep-card lr-report" aria-label="Progress report">
      <header class="lr-head">
        <div><p class="lh-kicker">Progress report · ${escapeHtml(data.period.label)}</p><h2>${escapeHtml(data.learner.name)}</h2>
          <p>${escapeHtml([classText(data.academic.grade), data.academic.board, data.academic.medium && `${data.academic.medium} medium`].filter(Boolean).join(" · "))}</p></div>
        <small>Prepared ${escapeHtml(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))}</small>
      </header>
      <div class="lr-stats">
        ${[["Chapters covered", summary.chaptersCovered], ["Lessons taught", summary.lessonsTaught], ["Lessons attended", summary.attended],
          ["Objectives met", summary.objectivesMet], ["Still working on", summary.objectivesWorking], ["Practice average", summary.practiceAverage === null ? "–" : `${summary.practiceAverage}%`]]
          .map(([label, value]) => `<div><strong>${escapeHtml(String(value))}</strong><span>${label}</span></div>`).join("")}
      </div>
      ${summary.lessonsMissed ? `<p class="lr-note">${icon("triangle-alert")}${summary.lessonsMissed} planned lesson${summary.lessonsMissed === 1 ? " was" : "s were"} not taught this period.</p>` : ""}
      <section><h3>Syllabus so far</h3>
        ${data.subjects.length ? table(["Subject", "Chapters", "Mastered", "Practised", "Taught", "Not started"], data.subjects.map((subject) => `<tr><th scope="row">${escapeHtml(subject.name)}</th><td>${subject.total}</td><td>${subject.counts.mastered}</td><td>${subject.counts.practised}</td><td>${subject.counts.taught}</td><td>${subject.counts.not_started}</td></tr>`)) : '<p class="cl-muted">No library subjects chosen.</p>'}
      </section>
      <section><h3>Chapters covered this period</h3>
        ${data.chapters.length ? `<ul class="lr-list">${data.chapters.map((chapter) => `<li><strong>${escapeHtml(chapter.subject)}</strong> · Chapter ${chapter.number}: ${escapeHtml(chapter.title)}</li>`).join("")}</ul>` : '<p class="cl-muted">No chapters were taught or practised in this period.</p>'}
      </section>
      <section><h3>Practice</h3>
        ${data.practice.length ? table(["Subject", "Quizzes taken", "Average score"], data.practice.map((row) => `<tr><th scope="row">${escapeHtml(row.subject)}</th><td>${row.attempts}</td><td>${row.average}%</td></tr>`)) : '<p class="cl-muted">No Practice quizzes taken in this period.</p>'}
      </section>
      <section><h3>Learning objectives</h3>
        ${data.objectives.length ? table(["Subject", "Objective", "Result"], data.objectives.map((row) => `<tr><td>${escapeHtml(row.subject)}</td><td>${row.code ? `<b>${escapeHtml(row.code)}</b> ` : ""}${escapeHtml(row.text)}</td><td>${objectiveWords[row.status]}</td></tr>`)) : '<p class="cl-muted">No objectives were checked in this period.</p>'}
      </section>
      <section><h3>Notes from teachers</h3>
        ${data.teacherNotes.length ? `<ul class="lr-list">${data.teacherNotes.map((note) => `<li><strong>${escapeHtml(note.title)}</strong> · ${escapeHtml(note.author || "")}${note.date ? ` · ${escapeHtml(new Date(note.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))}` : ""}<p>${escapeHtml(note.note)}</p></li>`).join("")}</ul>` : '<p class="cl-muted">No notes this period.</p>'}
      </section>
      <footer class="lr-foot">EduPilot · Learn and Practice content is written by EduPilot, not copied from textbooks.</footer>
    </article>`;
}

async function showReport({ quiet = false } = {}) {
  const route = "learning-report";
  if (!quiet) shell(route, epLoadingState("Preparing the report…"));
  try {
    const { learners, learnerId } = await learnerSetup();
    if (!learnerId) return shell(route, noLearner());
    const data = await api(`/api/progress/report?learnerId=${learnerId}&period=${state.reportPeriod}&date=${state.reportMonth}`);
    if (currentRoute() !== route) return;
    registerDownload("learning-report", () => reportDocument(data));
    shell(route, renderReport(data, learners, learnerId));
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Report unavailable", error));
  }
}

/* ================= Subject page (Phase 3) ================= */

function renderSubject(data) {
  const book = data.books.find((item) => item.id === state.bookId) || data.books.find((item) => item.id === data.preferredBookId) || data.books[0];
  const chapters = book?.chapters || [];
  const mastered = chapters.filter((chapter) => chapter.status === "mastered").length;
  return `<a class="lh-back" href="#${role() === "student" ? "my-subjects" : "learning-map"}">${icon("arrow")}${role() === "student" ? "My subjects" : "Syllabus map"}</a>
    <section class="ep-card lh-hero"><span class="lh-hero-icon">${icon("book-open")}</span>
      <div><p class="lh-kicker">${escapeHtml(data.board.shortName)} · ${escapeHtml(data.subject.grade.label)}</p><h2>${escapeHtml(data.subject.name)}</h2>
        <p>${chapters.length ? `${chapters.length} chapters · ${mastered} mastered` : "Chapters are being added"}</p></div>
      ${book?.officialUrl ? `<a class="ep-button ep-button-secondary" href="${escapeHtml(book.officialUrl)}" target="_blank" rel="noopener noreferrer">${icon("external")}Open book</a>` : ""}
    </section>
    ${data.books.length > 1 ? `<div class="cl-tabs lc-books" role="tablist" aria-label="Book">${data.books.map((item) => `<button type="button" role="tab" aria-selected="${item.id === book.id}" class="${item.id === book.id ? "is-active" : ""}" data-lc-book="${item.id}">${escapeHtml(item.medium ? `${item.medium} medium` : item.title)}</button>`).join("")}</div>` : ""}
    ${chapters.length ? `<ol class="lc-chapter-list">${chapters.map((chapter) => `<li><button class="ep-card lc-chapter-row" type="button" data-lc-chapter="${chapter.id}">
        <span class="lm-no">${chapter.number}</span>
        <span class="lc-chapter-copy"><strong>${escapeHtml(chapter.title)}</strong>
          <small>${[chapter.hasLearn ? "Notes" : "", chapter.hasPractice ? "Practice" : "", chapter.objectives.total ? `${chapter.objectives.met}/${chapter.objectives.total} goals met` : ""].filter(Boolean).join(" · ") || "Book only for now"}</small></span>
        ${chapterBadge(chapter.status)}${icon("chevron", "lc-go")}
      </button></li>`).join("")}</ol>`
    : epEmptyState({ title: "Chapters coming soon", text: "EduPilot is adding this book's chapters. You can still open the book on the board's website." })}`;
}

async function showSubject({ quiet = false } = {}) {
  const route = "learn-subject";
  const subjectId = sessionStorage.getItem("edupilotLearnSubject");
  if (!subjectId) return shell(route, epEmptyState({ title: "Choose a subject", text: "Open a subject from My subjects or the syllabus map.", action: '<a class="ep-button ep-button-primary" href="#learning-map">Open the syllabus map</a>' }));
  if (!quiet) shell(route, epLoadingState("Loading chapters…"));
  try {
    const { learnerId } = await learnerSetup();
    const query = learnerQuery(learnerId);
    const data = await api(`/api/learn/subjects/${encodeURIComponent(subjectId)}${query ? `?${query}` : ""}`);
    if (currentRoute() !== route) return;
    state.data = data;
    shell(route, renderSubject(data), data.subject.name);
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Subject unavailable", error));
  }
}

/* ================= Chapter page (Phase 3) ================= */

const chapterTabs = [["book", "Book", "book"], ["learn", "Learn", "sparkles"], ["practice", "Practice", "target"], ["teacher", "From my teacher", "presentation"]];

const paragraphs = (value) => String(value || "").split(/\n{2,}|\n/).filter(Boolean).map((part) => `<p>${escapeHtml(part)}</p>`).join("");

function bookTab(data) {
  const { chapter } = data;
  const url = chapter.book.officialUrl || chapter.board.officialUrl;
  return `<section class="ep-card lc-panel lc-book">
      <span class="lc-book-art">${icon("book")}</span>
      <div class="lc-book-copy"><h3>${escapeHtml(chapter.book.title)}</h3>
        <p>Read chapter ${chapter.number}, <strong>${escapeHtml(chapter.title)}</strong>, in the official book. It opens on the ${escapeHtml(chapter.board.name)} website in a new tab.</p>
        ${url ? `<a class="ep-button ep-button-primary" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${icon("external")}Open the book</a>` : '<p class="cl-muted">No link to this book yet.</p>'}
      </div>
    </section>
    ${data.topics.length ? `<section class="ep-card lc-panel"><h3>Topics in this chapter</h3><ol class="lc-topics">${data.topics.map((topic) => `<li>${escapeHtml(topic.title)}</li>`).join("")}</ol></section>` : ""}
    <section class="ep-card lc-panel"><h3>What you'll learn</h3>
      ${data.objectives.length ? `<ul class="lm-objectives">${data.objectives.map((item) => `<li>${item.code ? `<span class="cl-code">${escapeHtml(item.code)}</span>` : ""}<span>${escapeHtml(item.text)}</span>${objectiveBadge(item.status)}</li>`).join("")}</ul>` : '<p class="cl-muted">The learning objectives for this chapter haven\'t been added yet.</p>'}
    </section>`;
}

function learnTab(data) {
  const learn = data.learn;
  if (!learn) return epEmptyState({ title: "Notes are being written", text: "EduPilot's own notes for this chapter will appear here after review. Meanwhile, read the chapter in the book." });
  return `<article class="ep-card lc-panel lc-learn">
      <h3>${icon("sparkles")}Explanation</h3>${paragraphs(learn.explanation)}
    </article>
    ${learn.keyWords?.length ? `<section class="ep-card lc-panel"><h3>${icon("bookmark")}Key words</h3><dl class="lc-words">${learn.keyWords.map((word) => `<div><dt>${escapeHtml(word.term)}</dt><dd>${escapeHtml(word.meaning)}</dd></div>`).join("")}</dl></section>` : ""}
    ${learn.examples?.length ? `<section class="ep-card lc-panel"><h3>${icon("pencil")}Worked examples</h3>${learn.examples.map((example, index) => `<div class="lc-example"><p class="lc-example-q"><b>Example ${index + 1}.</b> ${escapeHtml(example.problem)}</p>
        ${example.steps.length ? `<ol>${example.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>` : ""}
        ${example.answer ? `<p class="lc-example-a">${icon("circle-check")}<span><b>Answer:</b> ${escapeHtml(example.answer)}</span></p>` : ""}</div>`).join("")}</section>` : ""}
    <section class="ep-card lc-panel lc-summary"><h3>${icon("clipboard-check")}Summary</h3>${paragraphs(learn.summary)}</section>
    <p class="ep-caption">Written by EduPilot in its own words and checked before publishing. Always read the chapter in the book too.</p>`;
}

function quizQuestion(question, index, result) {
  const answer = state.quiz.answers[question.id];
  const marked = result?.results.find((item) => item.questionId === question.id);
  const body = question.type === "choice"
    ? `<div class="lc-options">${question.options.map((option, optionIndex) => {
      const mark = marked ? (optionIndex === marked.answer ? "is-right" : String(optionIndex) === String(marked.given) ? "is-wrong" : "") : "";
      return `<label class="lc-option ${mark}"><input type="radio" name="${question.id}" value="${optionIndex}" ${String(answer) === String(optionIndex) ? "checked" : ""} ${marked ? "disabled" : ""}><span>${escapeHtml(option)}</span></label>`;
    }).join("")}</div>`
    : `<input class="lc-short" name="${question.id}" value="${escapeHtml(answer ?? "")}" maxlength="200" autocomplete="off" ${marked ? "disabled" : ""} aria-label="Your answer">`;
  return `<fieldset class="lc-q ${marked ? (marked.correct ? "is-right" : "is-wrong") : ""}">
    <legend><span class="lc-q-no">${index + 1}</span><span>${escapeHtml(question.prompt)}</span></legend>
    ${body}
    ${marked ? `<p class="lc-feedback">${icon(marked.correct ? "circle-check" : "circle-x")}<span><b>${marked.correct ? "Correct." : "Not quite."}</b>
        ${!marked.correct && question.type === "short" ? ` The answer is <b>${escapeHtml(marked.answer)}</b>.` : ""} ${escapeHtml(marked.explanation || "")}</span></p>`
      : question.hint ? `<details class="lc-hint"><summary>${icon("help")}Show a hint</summary><p>${escapeHtml(question.hint)}</p></details>` : ""}
  </fieldset>`;
}

function practiceTab(data) {
  if (!data.practice) return epEmptyState({ title: "Practice is being written", text: "Quiz questions for this chapter will appear here after review." });
  const questions = data.practice.questions;
  if (!data.canPractice) {
    return `<section class="ep-card lc-panel"><h3>${icon("target")}Practice quiz · ${questions.length} questions</h3>
      <p>${role() === "student" ? "" : "Your learner takes this quiz from their own account. Their best score counts toward the chapter's status."}</p>
      ${data.lastAttempt ? `<p class="lc-last">${icon("chart")}Last score: <b>${data.lastAttempt.score}/${data.lastAttempt.total} (${data.lastAttempt.percent}%)</b> on ${escapeHtml(new Date(data.lastAttempt.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))}</p>` : '<p class="cl-muted">Not taken yet.</p>'}
      <ol class="lc-preview">${questions.map((question) => `<li>${escapeHtml(question.prompt)}</li>`).join("")}</ol></section>`;
  }
  if (state.quiz?.contentId !== data.practice.id) state.quiz = { contentId: data.practice.id, answers: {}, result: null };
  const result = state.quiz.result;
  return `<form class="lc-quiz" data-lc-quiz>
    ${result ? `<section class="ep-card lc-score ${result.percent >= 80 ? "is-great" : ""}"><strong>${result.score}/${result.total}</strong><span>${result.percent}% · ${escapeHtml(result.message)}</span>
        <button class="ep-button ep-button-primary" type="button" data-lc-retry>${icon("refresh")}Try again</button></section>`
      : `<section class="ep-card lc-quiz-head"><h3>${icon("target")}${questions.length} questions</h3><p>Answer each question, then check your answers. Use a hint if you're stuck.</p>
        ${data.lastAttempt ? `<p class="lc-last">Your last score: <b>${data.lastAttempt.percent}%</b></p>` : ""}</section>`}
    ${questions.map((question, index) => quizQuestion(question, index, result)).join("")}
    ${result ? "" : `<div class="lc-quiz-foot"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Check my answers</button></div>`}
  </form>`;
}

const fileKinds = { image: "Photo", pdf: "PDF", document: "Word", spreadsheet: "Excel", slides: "PowerPoint", video: "Video", audio: "Audio" };

// Files from My materials linked to this chapter that this user added or that were shared with them.
function filesSection(data) {
  const files = data.files || [];
  return `<section class="ep-card lc-panel lc-files">
    <div class="lc-files-head"><h3>${icon("folder-open")}Shared files</h3>
      <button class="ep-button ep-button-secondary cl-small" type="button" data-lc-add-file>${icon("upload")}Add a file for this chapter</button></div>
    ${files.length ? `<ul>${files.map((file) => `<li>${icon(file.kind === "image" ? "image" : file.kind === "video" ? "video" : file.kind === "audio" ? "mic" : "file")}
        <span><strong>${escapeHtml(file.title)}</strong><small>${escapeHtml(fileKinds[file.kind] || "File")} · ${file.isOwner ? "Added by you" : `From ${escapeHtml(file.owner.name)}`}</small></span>
        <a class="ep-button ep-button-quiet cl-small" href="${escapeHtml(file.fileUrl)}?download=1" download>${icon("download")}Download</a>
        <a class="ep-button ep-button-quiet cl-small" href="#materials" data-lc-file-open="${file.id}">Open</a></li>`).join("")}</ul>`
      : `<p class="cl-muted">No files for this chapter yet. Worksheets, photos and recordings shared for this chapter appear here.</p>`}
  </section>`;
}

function teacherTab(data) {
  const plans = data.fromTeacher;
  const note = data.canWriteNote ? `<form class="ep-card lc-panel lc-note-form" data-lc-note>
      <h3>${icon("pencil")}Add a note for learners</h3>
      <p class="cl-muted">Share a tip or explanation for this chapter. EduPilot reviews notes before families see them, and your name is shown.</p>
      <label class="ep-field"><span>Title</span><input name="title" maxlength="120" required></label>
      <label class="ep-field"><span>Note</span><textarea name="body" rows="5" maxlength="5000" minlength="20" required></textarea></label>
      <div class="ep-actions"><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send for review</button></div>
      ${data.myNotes.length ? `<ul class="lc-my-notes">${data.myNotes.map((item) => `<li><strong>${escapeHtml(item.title)}</strong>${epBadge(item.status === "rejected" ? "Not approved" : "Waiting for review", item.status === "rejected" ? "red" : "orange")}</li>`).join("")}</ul>` : ""}
    </form>` : "";
  return `${plans.length ? `<section class="lc-plans">${plans.map((plan) => `<article class="ep-card lc-plan">
      <header><div><small>${escapeHtml(lessonTypeLabels[plan.lessonType])} · ${escapeHtml(formatWhen(plan.scheduledAt))}</small><h3>${escapeHtml(plan.title)}</h3><small>${escapeHtml(plan.author.name)}</small></div>${planBadge(plan.status)}</header>
      ${plan.parentTip ? `<p class="lc-tip">${icon("info")}<span><b>Tip for home:</b> ${escapeHtml(plan.parentTip)}</span></p>` : ""}
      ${plan.homework ? `<p class="lc-tip lc-tip-hw">${icon("clipboard")}<span><b>Homework:</b> ${escapeHtml(plan.homework.title)}</span></p>` : ""}
      ${plan.materials.length ? `<ul class="lc-materials">${plan.materials.map((item) => `<li>${item.url ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${icon("external")}${escapeHtml(item.label)}</a>` : `${icon("file")}${escapeHtml(item.label)}`}</li>`).join("")}</ul>` : ""}
      <button class="ep-button ep-button-secondary cl-small" type="button" data-lc-plan-open="${plan.id}">Open lesson</button>
    </article>`).join("")}</section>` : epEmptyState({ title: "Nothing from a teacher yet", text: "Lessons planned for this chapter, with their homework and files, appear here." })}
    ${filesSection(data)}
    ${data.notes.length ? `<section class="ep-card lc-panel"><h3>${icon("message")}Teacher notes</h3>${data.notes.map((item) => `<article class="lc-teacher-note"><h4>${escapeHtml(item.title)}</h4>${paragraphs(item.body)}<small>By ${escapeHtml(item.author)}</small></article>`).join("")}</section>` : ""}
    ${note}`;
}

function renderChapter(data) {
  const { chapter } = data;
  const tab = state.chapterTab;
  const panel = { book: bookTab, learn: learnTab, practice: practiceTab, teacher: teacherTab }[tab](data);
  return `<a class="lh-back" href="#learn-subject" data-lc-subject="${chapter.subject.id}">${icon("arrow")}${escapeHtml(chapter.subject.name)}</a>
    <section class="ep-card lh-hero lc-hero"><span class="lh-hero-icon lc-hero-no">${chapter.number}</span>
      <div><p class="lh-kicker">${escapeHtml(chapter.board.shortName)} · ${escapeHtml(chapter.grade.label)} · ${escapeHtml(chapter.subject.name)}</p><h2>${escapeHtml(chapter.title)}</h2>
        <p>${chapterBadge(data.status)}${data.progress?.bestPercent != null ? ` <span class="lc-best">Best Practice score ${data.progress.bestPercent}%</span>` : ""}</p></div>
      <div class="lc-hero-actions">
        ${data.canPlan ? `<button class="ep-button ep-button-primary" type="button" data-lc-plan>${icon("plus")}Plan this chapter</button>` : ""}
        ${role() === "system" ? `<button class="ep-button ep-button-secondary" type="button" data-lc-content>${icon("settings")}Manage content</button>` : ""}
      </div>
    </section>
    <div class="lc-tabs" role="tablist" aria-label="Chapter">${chapterTabs.map(([key, label, iconName]) => `<button type="button" role="tab" aria-selected="${key === tab}" class="${key === tab ? "is-active" : ""}" data-lc-tab="${key}">${icon(iconName)}${label}${key === "teacher" && data.fromTeacher.length + (data.files?.length || 0) ? `<b>${data.fromTeacher.length + (data.files?.length || 0)}</b>` : ""}</button>`).join("")}</div>
    <div class="lc-body" role="tabpanel">${panel}</div>`;
}

async function showChapter({ quiet = false } = {}) {
  const route = "learn-chapter";
  const chapterId = sessionStorage.getItem("edupilotLearnChapter");
  if (!chapterId) return shell(route, epEmptyState({ title: "Choose a chapter", text: "Open a chapter from a subject or the syllabus map.", action: '<a class="ep-button ep-button-primary" href="#learning-map">Open the syllabus map</a>' }));
  if (state.chapterId !== chapterId) Object.assign(state, { chapterId, chapterTab: "book", quiz: null });
  const askedTab = sessionStorage.getItem("edupilotChapterTab");
  if (askedTab) {
    state.chapterTab = askedTab;
    sessionStorage.removeItem("edupilotChapterTab");
  }
  if (!quiet) shell(route, epLoadingState("Loading the chapter…"));
  try {
    const { learnerId } = await learnerSetup();
    const query = learnerQuery(learnerId);
    const [data, files] = await Promise.all([
      api(`/api/learn/chapters/${encodeURIComponent(chapterId)}${query ? `?${query}` : ""}`),
      api(`/api/materials?view=all&chapterId=${encodeURIComponent(chapterId)}`).catch(() => ({ materials: [] })),
    ]);
    if (currentRoute() !== route) return;
    data.files = files.materials;
    state.data = data;
    shell(route, renderChapter(data), `Chapter ${data.chapter.number}`);
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Chapter unavailable", error));
  }
}

function redrawChapter() {
  shell("learn-chapter", renderChapter(state.data), `Chapter ${state.data.chapter.number}`);
}

/* ================= Entry, realtime, events ================= */

export async function renderLearningPage(route, options = {}) {
  if (route === "learning-week") return showWeek(options);
  if (route === "learning-map") return showMap(options);
  if (route === "learning-report") return showReport(options);
  if (route === "learn-subject") return showSubject(options);
  if (route === "learn-chapter") return showChapter(options);
}

export function handleLearningRealtime(message) {
  if (!["lesson-plans-updated", "learning-progress-updated", "materials-updated"].includes(message.type)) return;
  const route = currentRoute();
  if (!learningRoutes.has(route)) return;
  if (message.type === "materials-updated" && route !== "learn-chapter") return;
  if (route === "learn-chapter" && state.chapterTab === "practice") return;
  void renderLearningPage(route, { quiet: true });
}

function readQuizAnswers(form) {
  const answers = {};
  for (const question of state.data.practice.questions) {
    const field = form.elements[question.id];
    if (!field) continue;
    const value = question.type === "choice" ? form.querySelector(`input[name="${question.id}"]:checked`)?.value : field.value;
    if (value !== undefined && value !== "") answers[question.id] = question.type === "choice" ? Number(value) : value;
  }
  return answers;
}

document.addEventListener("change", (event) => {
  const learner = event.target.closest?.("[data-lh-learner]");
  if (learner) {
    chooseLearner(learner.value);
    void renderLearningPage(currentRoute());
    return;
  }
  const month = event.target.closest?.("[data-lr-month]");
  if (month && month.value) {
    state.reportMonth = month.value;
    void showReport();
    return;
  }
  const quiz = event.target.closest?.("[data-lc-quiz]");
  if (quiz && state.data?.practice) state.quiz.answers = readQuizAnswers(quiz);
});

document.addEventListener("click", (event) => {
  if (!learningRoutes.has(currentRoute())) return;
  const target = event.target.closest("button, a");
  if (!target) return;
  const data = target.dataset;
  if (data.lwWeek) {
    const current = state.week ? parseDay(state.week) : weekStart();
    state.week = data.lwWeek === "today" ? dayKey(weekStart()) : dayKey(addDays(current, data.lwWeek === "next" ? 7 : -7));
    return void showWeek();
  }
  if (data.lwOpen) {
    if (data.lwOpen === "lesson") return openPlan(data.id);
    window.location.hash = { homework: "assignments-hub", live: "live-classes", study: role() === "student" ? "study-plan" : "family-planner", self: "study-plan" }[data.lwOpen];
    return;
  }
  if ("lwPlan" in data) return openPlanEditor({ learnerIds: state.learnerId ? [state.learnerId] : [] });
  if (data.lmOpen) return openChapter(data.lmOpen, data.subject);
  if (data.lmCourse) {
    sessionStorage.setItem("edupilotLearningCourseId", data.lmCourse);
    window.location.hash = "course-detail";
    return;
  }
  if (data.lmEnrol) {
    target.disabled = true;
    return void api(`/api/learning/courses/${encodeURIComponent(data.lmEnrol)}/enroll-learner`, { method: "POST", body: JSON.stringify({ learnerId: state.learnerId }) })
      .then((result) => { toast(result.message); return showMap({ quiet: true }); })
      .catch((error) => { target.disabled = false; toast(error.message); });
  }
  if (data.lmPlan) {
    return openPlanEditor({ chapterId: data.lmPlan, subjectId: data.subject, learnerIds: state.learnerId ? [state.learnerId] : [] });
  }
  if (data.lrPeriod) {
    state.reportPeriod = data.lrPeriod;
    return void showReport();
  }
  if (data.lcBook) {
    state.bookId = data.lcBook;
    return shell("learn-subject", renderSubject(state.data), state.data.subject.name);
  }
  if (data.lcChapter) return openChapter(data.lcChapter);
  if (data.lcSubject) {
    event.preventDefault();
    return openSubject(data.lcSubject);
  }
  if (data.lcTab) {
    state.chapterTab = data.lcTab;
    return redrawChapter();
  }
  if ("lcRetry" in data) {
    state.quiz = { contentId: state.data.practice.id, answers: {}, result: null };
    redrawChapter();
    return void showChapter({ quiet: true });
  }
  if (data.lcPlanOpen) return openPlan(data.lcPlanOpen);
  if ("lcPlan" in data) {
    const learnerId = state.data.learnerId || state.learnerId;
    return openPlanEditor({ chapterId: state.data.chapter.id, subjectId: state.data.chapter.subject.id, learnerIds: learnerId && role() !== "system" ? [learnerId] : [] });
  }
  if ("lcAddFile" in data) {
    const { chapter } = state.data;
    const learnerId = role() === "student" ? null : state.data.learnerId || state.learnerId || null;
    return addMaterialFor({ chapterId: chapter.id, chapterTitle: `Ch ${chapter.number}: ${chapter.title}`, subjectId: chapter.subject.id, subject: chapter.subject.name, learnerId });
  }
  if (data.lcFileOpen) {
    event.preventDefault();
    sessionStorage.setItem("edupilotMaterialOpen", data.lcFileOpen);
    window.location.hash = "materials";
    return;
  }
  if ("lcContent" in data) {
    sessionStorage.setItem("edupilotContentChapter", state.data.chapter.id);
    window.location.hash = "curriculum-content";
  }
});

document.addEventListener("submit", async (event) => {
  const quiz = event.target.closest("[data-lc-quiz]");
  const note = event.target.closest("[data-lc-note]");
  if (!quiz && !note) return;
  event.preventDefault();
  const submit = event.target.querySelector('[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    if (quiz) {
      const answers = readQuizAnswers(quiz);
      const unanswered = state.data.practice.questions.length - Object.keys(answers).length;
      if (unanswered && !window.confirm(`${unanswered} question${unanswered === 1 ? " is" : "s are"} not answered. Check your answers anyway?`)) return;
      state.quiz.answers = answers;
      state.quiz.result = await api(`/api/learn/chapters/${state.data.chapter.id}/practice`, { method: "POST", body: JSON.stringify({ contentId: state.data.practice.id, answers }) });
      redrawChapter();
      document.querySelector(".lc-score")?.scrollIntoView({ behavior: "smooth", block: "center" });
      void showChapter({ quiet: true });
      return;
    }
    const form = new FormData(note);
    const result = await api(`/api/learn/chapters/${state.data.chapter.id}/notes`, { method: "POST", body: JSON.stringify({ title: form.get("title"), body: form.get("body") }) });
    toast(result.message);
    await showChapter({ quiet: true });
  } catch (error) {
    toast(error.message);
  } finally {
    if (submit?.isConnected) submit.disabled = false;
  }
});
