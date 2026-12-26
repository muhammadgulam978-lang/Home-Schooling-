// Curriculum Phase 6 analytics.
//   teaching-progress   teacher/tutor: each connected learner's lessons, Practice and objectives to work on
//   curriculum-coverage admin / Super Admin: syllabus coverage by board, class and subject; lesson plans per teacher
// Server: /api/progress/teacher, /api/progress/coverage.
import { icon, escapeHtml, classText } from "../utils.js";
import { epEmptyState, epLoadingState, epPage, epStat, epAvatar, epBadge } from "../components/ui-kit.js";
import { api, currentRoute, role, chooseLearner, openChapter, openPlanEditor, errorCard, objectiveInfo } from "../components/learning-common.js";
import { registerDownload, downloadButton, block, chart } from "../components/document-download.js";

export const curriculumInsightRoutes = new Set(["teaching-progress", "curriculum-coverage"]);

const state = { allAcademies: false };

function shell(route, content) {
  const [title, subtitle] = route === "teaching-progress"
    ? ["Learner progress", "LESSONS · PRACTICE · OBJECTIVES TO WORK ON"]
    : ["Curriculum coverage", "SYLLABUS COVERED · LESSON PLANS BY TEACHER"];
  document.querySelector("#app").innerHTML = window.appShared.renderShell(epPage(`<div class="lh-page">${content}</div>`), title, subtitle);
}

function learnerCard(learner) {
  const lessons = learner.lessons;
  return `<article class="ep-card li-learner">
    <header class="li-learner-head">${epAvatar(learner.name)}<div><h3>${escapeHtml(learner.name)}</h3><small>${escapeHtml([classText(learner.grade), learner.board].filter(Boolean).join(" · ") || "Class not set")}</small></div></header>
    <dl class="li-facts">
      <div><dt>Scheduled</dt><dd>${lessons.scheduled}</dd></div>
      <div><dt>Taught</dt><dd>${lessons.taught}</dd></div>
      <div class="${lessons.missed ? "is-warn" : ""}"><dt>Needs rescheduling</dt><dd>${lessons.missed}</dd></div>
      <div><dt>Practice (60 days)</dt><dd>${learner.practice.average === null ? "–" : `${learner.practice.average}%`}<small>${learner.practice.attempts} quiz${learner.practice.attempts === 1 ? "" : "zes"}</small></dd></div>
    </dl>
    ${learner.needsHelp.length ? `<div class="li-help"><h4>${icon("target")}To work on</h4><ul>${learner.needsHelp.map((chapter) => `<li>
        <button class="cp-link" type="button" data-li-chapter="${chapter.id}" data-learner="${learner.id}">${escapeHtml(chapter.subject)} · Ch ${chapter.number}: ${escapeHtml(chapter.title)}</button>
        <ul>${chapter.objectives.map((objective) => `<li><span>${escapeHtml(objective.text)}</span>${epBadge(objectiveInfo[objective.status][0], objectiveInfo[objective.status][1])}</li>`).join("")}</ul>
        <button class="ep-button ep-button-quiet cl-small" type="button" data-li-plan="${chapter.id}" data-learner="${learner.id}">${icon("refresh")}Plan a revision lesson</button>
      </li>`).join("")}</ul></div>` : `<p class="cl-muted li-none">${icon("circle-check")}No objectives marked "partly" or "not yet".</p>`}
    <div class="li-links">
      <button class="ep-button ep-button-secondary cl-small" type="button" data-li-go="learning-week" data-learner="${learner.id}">${icon("calendar")}Week</button>
      <button class="ep-button ep-button-secondary cl-small" type="button" data-li-go="learning-map" data-learner="${learner.id}">${icon("layers")}Syllabus map</button>
      <button class="ep-button ep-button-secondary cl-small" type="button" data-li-go="learning-report" data-learner="${learner.id}">${icon("file-chart-column")}Report</button>
    </div>
  </article>`;
}

async function showTeacher() {
  const route = "teaching-progress";
  if (!["teacher", "tutor"].includes(role())) return shell(route, epEmptyState({ title: "Teachers only", text: "This page shows a teacher's connected learners." }));
  shell(route, epLoadingState("Loading your learners…"));
  try {
    const data = await api("/api/progress/teacher");
    if (currentRoute() !== route) return;
    const learners = data.learners;
    const total = (key) => learners.reduce((sum, learner) => sum + learner.lessons[key], 0);
    registerDownload("teaching-progress", () => ({
      title: "Learner progress",
      subtitle: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
      blocks: [
        block.stats([["Learners", learners.length], ["Lessons scheduled", total("scheduled")], ["Lessons taught", total("taught")], ["Need rescheduling", total("missed")]]),
        block.charts(
          chart.stacked("Lessons by learner", [["Taught", "good"], ["Scheduled", "info"], ["Needs rescheduling", "warn"]], learners.map((learner) => [learner.name, [learner.lessons.taught, learner.lessons.scheduled, learner.lessons.missed]])),
          chart.bars("Practice average (60 days)", learners.filter((learner) => learner.practice.average !== null).map((learner) => [learner.name, learner.practice.average, `${learner.practice.average}%`]), { max: 100 })),
        ...block.section("Learners", block.table(["Learner", "Class", "Scheduled", "Taught", "Needs rescheduling", "Practice (60 days)", "Quizzes"], learners.map((learner) => [
          learner.name, [classText(learner.grade), learner.board].filter(Boolean).join(" · "), learner.lessons.scheduled, learner.lessons.taught, learner.lessons.missed,
          learner.practice.average === null ? "" : `${learner.practice.average}%`, learner.practice.attempts]))),
        ...block.section("To work on", block.table(["Learner", "Subject", "Chapter", "Objective", "Result"], learners.flatMap((learner) => learner.needsHelp.flatMap((chapter) => chapter.objectives.map((objective) => [
          learner.name, chapter.subject, `${chapter.number}: ${chapter.title}`, objective.text, objectiveInfo[objective.status][0]]))))),
      ],
    }));
    shell(route, learners.length ? `<div class="ep-actions">${downloadButton("teaching-progress")}</div><div class="ep-grid ep-stats lh-stats">
        ${epStat({ value: String(learners.length), label: learners.length === 1 ? "Learner" : "Learners", iconName: "users", tone: "blue" })}
        ${epStat({ value: String(total("scheduled")), label: "Lessons scheduled", iconName: "calendar", tone: "teal" })}
        ${epStat({ value: String(total("taught")), label: "Lessons taught", iconName: "circle-check", tone: "green" })}
        ${epStat({ value: String(total("missed")), label: "Need rescheduling", iconName: "triangle-alert", tone: "orange" })}
      </div>
      <div class="li-grid">${learners.map(learnerCard).join("")}</div>`
      : epEmptyState({ title: "No learners yet", text: "Learners appear here once you accept their request to connect.", action: '<a class="ep-button ep-button-primary" href="#teacher-requests">Open Requests</a>' }));
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Progress unavailable", error));
  }
}

async function showCoverage() {
  const route = "curriculum-coverage";
  if (!["admin", "system"].includes(role())) return shell(route, epEmptyState({ title: "Admins only", text: "Curriculum coverage is for academy admins." }));
  shell(route, epLoadingState("Working out coverage…"));
  try {
    const data = await api(`/api/progress/coverage${state.allAcademies ? "?all=1" : ""}`);
    if (currentRoute() !== route) return;
    const plansTaught = data.teachers.reduce((sum, row) => sum + row.taught, 0);
    registerDownload("curriculum-coverage", () => ({
      title: "Curriculum coverage",
      subtitle: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
      meta: role() === "system" ? [["Showing", state.allAcademies ? "All academies" : "This academy"]] : [],
      blocks: [
        block.stats([["Learners on library subjects", data.learnersCounted], ["Subjects being studied", data.coverage.length], ["People planning lessons", data.teachers.length], ["Lessons taught", plansTaught]]),
        block.charts(
          chart.bars("Syllabus covered", data.coverage.map((row) => [`${row.subject} · ${row.grade}`, row.percent, `${row.percent}%`]), { max: 100 }),
          chart.stacked("Lesson plans by teacher", [["Taught", "good"], ["Scheduled", "info"], ["Needs rescheduling", "warn"], ["Draft", "neutral"]], data.teachers.map((row) => [row.name, [row.taught, row.scheduled, row.missed, row.draft]]))),
        ...block.section("Syllabus covered", block.table(["Board", "Class", "Subject", "Learners", "Chapters", "Covered"], data.coverage.map((row) => [row.board, row.grade, row.subject, row.learners, row.chapters, `${row.percent}%`]))),
        ...block.section("Lesson plans by teacher", block.table(["Name", "Role", "Drafts", "Scheduled", "Taught", "Needs rescheduling", "Cancelled"], data.teachers.map((row) => [row.name, row.role, row.draft, row.scheduled, row.taught, row.missed, row.cancelled]))),
      ],
    }));
    shell(route, `<div class="ep-actions">${downloadButton("curriculum-coverage")}</div>${role() === "system" ? `<section class="ep-card lr-controls"><label class="cl-switch"><input type="checkbox" data-li-all ${state.allAcademies ? "checked" : ""}><span></span>All academies</label></section>` : ""}
      <div class="ep-grid ep-stats lh-stats">
        ${epStat({ value: String(data.learnersCounted), label: "Learners on library subjects", iconName: "graduation-cap", tone: "blue" })}
        ${epStat({ value: String(data.coverage.length), label: "Subjects being studied", iconName: "book-open", tone: "teal" })}
        ${epStat({ value: String(data.teachers.length), label: "People planning lessons", iconName: "users", tone: "purple" })}
        ${epStat({ value: String(plansTaught), label: "Lessons taught", iconName: "circle-check", tone: "green" })}
      </div>
      <section class="ep-card lp-panel"><h3>${icon("layers")}Syllabus covered</h3>
        <p class="cl-muted">For each subject: how many learners study it and, on average, how much of the book's chapters they have been taught or practised.</p>
        ${data.coverage.length ? `<div class="cc-table-wrap"><table class="ep-table lr-table li-coverage"><thead><tr><th scope="col">Board</th><th scope="col">Class</th><th scope="col">Subject</th><th scope="col">Learners</th><th scope="col">Chapters</th><th scope="col">Covered</th></tr></thead>
          <tbody>${data.coverage.map((row) => `<tr><td>${escapeHtml(row.board)}</td><td>${escapeHtml(row.grade)}</td><th scope="row">${escapeHtml(row.subject)}</th><td>${row.learners}</td><td>${row.chapters || '<span class="cl-muted">none yet</span>'}</td>
            <td><span class="li-meter" role="img" aria-label="${row.percent}% covered"><i style="width:${row.percent}%"></i></span><b>${row.percent}%</b></td></tr>`).join("")}</tbody></table></div>`
          : '<p class="cl-muted">No learners have chosen library subjects yet.</p>'}
      </section>
      <section class="ep-card lp-panel"><h3>${icon("users")}Lesson plans by teacher</h3>
        ${data.teachers.length ? `<div class="cc-table-wrap"><table class="ep-table lr-table"><thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Drafts</th><th scope="col">Scheduled</th><th scope="col">Taught</th><th scope="col">Needs rescheduling</th><th scope="col">Cancelled</th></tr></thead>
          <tbody>${data.teachers.map((row) => `<tr><th scope="row">${escapeHtml(row.name)}</th><td>${escapeHtml(row.role)}</td><td>${row.draft}</td><td>${row.scheduled}</td><td>${row.taught}</td><td>${row.missed}</td><td>${row.cancelled}</td></tr>`).join("")}</tbody></table></div>`
          : '<p class="cl-muted">No lesson plans yet.</p>'}
        <a class="cl-link" href="#lesson-plans">${icon("external")}Open lesson plans</a>
      </section>`);
  } catch (error) {
    if (currentRoute() === route) shell(route, errorCard("Coverage unavailable", error));
  }
}

export function renderCurriculumInsightsPage(route) {
  return route === "teaching-progress" ? showTeacher() : showCoverage();
}

document.addEventListener("click", (event) => {
  if (!curriculumInsightRoutes.has(currentRoute())) return;
  const target = event.target.closest("button");
  if (!target) return;
  const data = target.dataset;
  if (data.learner) chooseLearner(data.learner);
  if (data.liGo) window.location.hash = data.liGo;
  if (data.liChapter) openChapter(data.liChapter);
  if (data.liPlan) openPlanEditor({ chapterId: data.liPlan, learnerIds: [Number(data.learner)], lessonType: "revision" });
});

document.addEventListener("change", (event) => {
  if (currentRoute() !== "curriculum-coverage" || !event.target.matches("[data-li-all]")) return;
  state.allAcademies = event.target.checked;
  void showCoverage();
});
