// Teacher / Tutor portal screens in the EduPilot design:
//   tutor-dashboard   Teacher (or Tutor) dashboard
//   tutor-roster      My learners
//   tutor-scheduling  Classes (the shared live-classes page)
//   rubric-workspace  Rubric review
//   educator-studio   Teaching studio
//   assessment-studio Assessment design (also assessment-blueprint, the admin's "Blueprints")
// Forms keep their data-form / data-op names and the .mock-feedback status line, so the
// existing handlers in app.js and educator.js still process them.
import { icon, escapeHtml } from "../utils.js";
import { currentApiUser } from "../session.js";
import { epActionCard, epAvatar, epBadge, epEmptyState, epIconBadge, epPage, epStat } from "../components/ui-kit.js";

export const teacherScreenRoutes = new Set([
  "tutor-dashboard", "tutor-roster", "tutor-scheduling", "rubric-workspace", "educator-studio", "assessment-studio", "assessment-blueprint",
]);

const reviewerRoles = ["teacher", "tutor", "admin"];

function screenTitle(route, role) {
  if (route === "tutor-dashboard") return role === "teacher" ? "Teacher dashboard" : "Tutor dashboard";
  return {
    "tutor-roster": "My learners",
    "tutor-scheduling": "Classes",
    "rubric-workspace": "Rubric review",
    "educator-studio": "Teaching studio",
    "assessment-studio": "Assessment design",
    "assessment-blueprint": "Assessment blueprints",
  }[route];
}

const subtitles = {
  "tutor-dashboard": "YOUR LEARNERS · COURSES · WORK TO REVIEW",
  "tutor-roster": "CONNECTED FAMILIES · LEARNERS IN YOUR COURSES",
  "tutor-scheduling": "SCHEDULED SESSIONS · INVITED LEARNERS",
  "rubric-workspace": "WRITTEN WORK · ASSESSMENT ATTEMPTS",
  "educator-studio": "ASSIGNMENTS · PARENT MESSAGES · ROSTER",
  "assessment-studio": "BLUEPRINTS · REVIEW · RELEASE",
  "assessment-blueprint": "BLUEPRINTS · REVIEW · RELEASE",
};

/* ---------- small pieces ---------- */

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function noticeLine(text, iconName = "shield") {
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon(iconName)}<span>${escapeHtml(text)}</span></div>`;
}

// `body` and `action` are trusted markup.
function panel(title, body, { action = "", category = title, className = "" } = {}) {
  return `<section class="ep-panel ${className}">${window.appShared.panelHeader(escapeHtml(title), action, category)}<div class="ep-card ep-panel-body">${body}</div></section>`;
}

const emptyLine = (text) => `<p class="ep-empty-line">${escapeHtml(text)}</p>`;
const pillLink = (href, label) => `<a class="ep-pill-link" href="#${escapeHtml(href)}">${escapeHtml(label)} ${icon("arrow")}</a>`;

const statusTones = {
  approved: "green", published: "green", active: "green",
  in_review: "orange", pending_review: "orange", revision_requested: "orange",
  draft: "slate", rejected: "red", withdrawn: "slate",
};
const statusLabels = { in_review: "In review", pending_review: "Pending review", revision_requested: "Changes asked for" };
function statusBadge(status) {
  const text = statusLabels[status] || String(status || "").replaceAll("_", " ");
  return epBadge(text.charAt(0).toUpperCase() + text.slice(1), statusTones[status] || "orange");
}

function record({ title, detail, iconName, tone = "blue", badge = "", actions = "" }) {
  return `<article class="ep-record"><span class="ep-record-mark ep-tone-${tone}">${icon(iconName)}</span><span class="ep-record-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></span>${badge}${actions}</article>`;
}

function field(label, control, hint = "") {
  return `<label class="ep-field"><span>${escapeHtml(label)}</span>${control}${hint ? `<small class="ep-caption">${escapeHtml(hint)}</small>` : ""}</label>`;
}

// An academy-ops form in the new design; handled by handleAcademyOperationsForm.
function opsForm(op, id, fields, submitLabel, { primary = false } = {}) {
  return `<form class="ep-form" data-form="academy-ops" data-op="${escapeHtml(op)}"${id ? ` data-id="${escapeHtml(id)}"` : ""}>
    ${fields ? `<div class="ep-fields">${fields}</div>` : ""}
    <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ${primary ? "ep-button-primary" : "ep-button-secondary"}" type="submit">${escapeHtml(submitLabel)}</button></div>
  </form>`;
}

const options = (items, valueKey, labelFor, placeholder) => `<option value="">${escapeHtml(placeholder)}</option>${items.map((item) =>
  `<option value="${escapeHtml(item[valueKey])}">${escapeHtml(labelFor(item))}</option>`).join("")}`;

const uniqueLearners = (roster) => [...new Map(roster.map((row) => [row.learner_id, row])).values()];

// Everyone the teacher teaches: Teacher Connect connections and course enrollments (GET /api/teacher/learners).
const loadTeacherLearners = () => window.edupilotApi.request("/api/teacher/learners").then((data) => data.learners);

function howLinked(learner) {
  const parts = [];
  if (learner.mySubjects.length) parts.push(`You teach ${learner.mySubjects.join(", ")}`);
  if (learner.courses.length) parts.push(learner.courses.map((course) => course.title).join(", "));
  if (!parts.length) parts.push(learner.connected ? "Connected · no subject given to you yet" : "");
  return [learner.grade, ...parts].filter(Boolean).join(" · ");
}

const linkBadges = (learner) => `${learner.connected ? epBadge("Connected", "teal", "users") : ""}${learner.courses.length ? epBadge(plural(learner.courses.length, "course"), "blue", "book-open") : ""}`;

function learnerSummary(learner) {
  return `<article class="ep-record tp-person">${epAvatar(learner.name)}<span class="ep-record-copy"><strong>${escapeHtml(learner.name)}</strong><small>${escapeHtml(howLinked(learner))}</small></span><span class="tp-link-badges">${linkBadges(learner)}</span></article>`;
}

function learnerCard(learner) {
  const subjects = learner.mySubjects.length
    ? `<p class="tp-learner-line">${icon("target")}<span><strong>You teach:</strong> ${escapeHtml(learner.mySubjects.join(", "))}</span></p>`
    : learner.connected ? `<p class="tp-learner-line is-muted">${icon("info")}<span>No subject given to you yet. The family chooses who teaches each subject in Home-school setup.</span></p>` : "";
  const courses = learner.courses.map((course) => `<p class="tp-learner-line">${icon("book-open")}<span>${escapeHtml(course.title)} · ${escapeHtml(course.subject)} · ${escapeHtml(course.grade)}</span>${statusBadge(course.status)}</p>`).join("");
  const family = learner.guardians.length ? `Parent: ${learner.guardians.join(", ")}` : "";
  return `<article class="ep-card tp-learner">
    <header class="tp-learner-head">${epAvatar(learner.name)}
      <span class="ep-record-copy"><strong>${escapeHtml(learner.name)}</strong><small>${escapeHtml([learner.grade, learner.board, family].filter(Boolean).join(" · "))}</small></span>
      <span class="tp-link-badges">${linkBadges(learner)}</span></header>
    ${subjects}${courses}
    <div class="cl-actions tp-learner-actions">
      ${learner.connected && learner.mySubjects.length ? `<button class="ep-button ep-button-secondary" type="button" data-tp-plans="${learner.id}">${icon("target")}Learner plans</button>` : ""}
      ${learner.chatId ? `<button class="ep-button ep-button-secondary" type="button" data-tp-chat="${escapeHtml(learner.chatId)}">${icon("message")}Message the family</button>` : ""}
      <a class="ep-button ep-button-ghost" href="#teaching-progress">${icon("chart")}Progress</a>
    </div>
  </article>`;
}

document.addEventListener("click", (event) => {
  const target = event.target.closest?.("[data-tp-plans], [data-tp-chat]");
  if (!target || !["tutor-roster", "tutor-dashboard", "educator-studio"].includes(window.location.hash.slice(1))) return;
  if (target.dataset.tpPlans) {
    sessionStorage.setItem("edupilotTeachLearner", target.dataset.tpPlans);
    window.location.hash = "teach-learner-plans";
  } else {
    sessionStorage.setItem("edupilotActiveChat", target.dataset.tpChat);
    window.location.hash = "messages";
  }
});
const schoolworkList = (items, role) => `<div class="ep-stack tp-schoolwork">${items.map((item) => window.appShared.renderSchoolworkItem(item, role)).join("")}</div>`;

/* ---------- screens ---------- */

async function dashboard(role) {
  const canReview = reviewerRoles.includes(role);
  const [learners, reviewData, schoolwork] = await Promise.all([
    loadTeacherLearners(),
    canReview ? window.edupilotApi.request("/api/learning/reviews") : Promise.resolve({ reviews: [] }),
    canReview ? window.edupilotApi.request("/api/schoolwork?kind=assignment") : Promise.resolve({ items: [] }),
  ]);
  const courseCount = new Set(learners.flatMap((learner) => learner.courses.map((course) => course.id))).size;
  const submitted = schoolwork.items.filter((item) => item.submission_status === "submitted");
  const attempts = reviewData.reviews.length;
  const workRows = submitted.slice(0, 5).map((item) => record({
    title: item.title, detail: `${item.learner_name || "Learner"} · ${item.course_title}`, iconName: "clipboard-check", tone: "orange",
    badge: epBadge("Submitted", "orange"),
  })).join("");
  return `${noticeLine("Your learners are the families who connected with you and the learners in courses you teach. Work and attempts come from your courses and families.")}
    <div class="ep-grid ep-stats">
      ${epStat({ value: `${courseCount}`, label: "Assigned courses", iconName: "book-open", tone: "blue" })}
      ${epStat({ value: `${learners.length}`, label: learners.length === 1 ? "Learner" : "Learners", iconName: "users", tone: "teal" })}
      ${epStat({ value: `${submitted.length}`, label: "Written work to review", iconName: "clipboard-check", tone: "orange" })}
      ${epStat({ value: `${attempts}`, label: "Assessment attempts to review", iconName: "clock", tone: "purple" })}
    </div>
    <section class="ep-panel">${window.appShared.panelHeader("Teaching actions", "", "actions")}
      <div class="ep-grid ep-grid-2 tp-actions">
        ${epActionCard({ title: "My learners", text: "Connected families and learners in your courses.", iconName: "users", tone: "teal", href: "#tutor-roster", linkLabel: "Open learners" })}
        ${epActionCard({ title: "Classes", text: "Schedule and run live classes.", iconName: "video", tone: "blue", href: "#tutor-scheduling", linkLabel: "Open classes" })}
        ${epActionCard({ title: "Rubric review", text: submitted.length ? `${plural(submitted.length, "piece")} of written work waiting.` : "No written work is waiting.", iconName: "clipboard-check", tone: "orange", href: "#rubric-workspace", linkLabel: "Review work" })}
        ${epActionCard({ title: "Marking queue", text: attempts ? `${plural(attempts, "assessment attempt")} waiting.` : "No assessment attempts are waiting.", iconName: "check", tone: "purple", href: "#marking-queue", linkLabel: "Open queue" })}
      </div>
    </section>
    <div class="ep-split ep-panel-grid">
      ${panel("Your learners", `<div class="ep-record-list">${learners.slice(0, 6).map(learnerSummary).join("") || emptyLine("No learners yet. Families connect with you from Find teachers.")}</div>`,
        { action: learners.length ? pillLink("tutor-roster", "All learners") : "", category: "learners" })}
      ${panel("Waiting for your review", `<div class="ep-record-list">${workRows || emptyLine("Nothing is waiting for your review.")}</div>`,
        { action: submitted.length ? pillLink("rubric-workspace", "Review all") : "", category: "review" })}
    </div>`;
}

async function roster() {
  const learners = await loadTeacherLearners();
  const connected = learners.filter((learner) => learner.connected).length;
  const inCourses = learners.filter((learner) => learner.courses.length).length;
  return `${noticeLine("Learners appear here when a family connects with you (Requests) or when they're enrolled in a course you teach.")}
    ${learners.length ? `<div class="ep-grid ep-stats">
      ${epStat({ value: `${learners.length}`, label: learners.length === 1 ? "Learner" : "Learners", iconName: "users", tone: "teal" })}
      ${epStat({ value: `${connected}`, label: "Connected families", iconName: "user-plus", tone: "blue" })}
      ${epStat({ value: `${inCourses}`, label: "In your courses", iconName: "book-open", tone: "purple" })}
    </div>
    <div class="tp-learner-grid">${learners.map(learnerCard).join("")}</div>`
    : epEmptyState({ title: "No learners yet", text: "When a family connects with you, or a learner joins a course you teach, they appear here.", action: '<a class="ep-button ep-button-primary" href="#teacher-requests">Open Requests</a>' })}`;
}

async function classes() {
  await window.appShared.refreshLiveClasses();
  const page = window.appShared.renderLiveLearningPage("live-classes");
  return { content: page?.content ?? null, subtitle: page?.subtitle };
}

async function rubricReview(role) {
  const canReview = reviewerRoles.includes(role);
  const [schoolwork, reviews] = await Promise.all([
    window.edupilotApi.request("/api/schoolwork?kind=assignment"),
    canReview ? window.edupilotApi.request("/api/learning/reviews") : Promise.resolve({ reviews: [] }),
  ]);
  const submitted = schoolwork.items.filter((item) => item.submission_status === "submitted");
  const attempts = reviews.reviews.length;
  return `${noticeLine("Scores and feedback you give here are saved to the learner's schoolwork and shared with their parents. Multiple-choice assessment attempts are reviewed in the marking queue.")}
    <div class="ep-grid ep-stats">
      ${epStat({ value: `${submitted.length}`, label: "Written work to review", iconName: "clipboard-check", tone: "orange" })}
      ${epStat({ value: `${attempts}`, label: "Assessment attempts to review", iconName: "clock", tone: "purple" })}
    </div>
    ${panel("Written work awaiting review", submitted.length ? schoolworkList(submitted, role) : emptyLine("No submitted written work is waiting for review."),
      { action: epBadge(`${submitted.length} submitted`, submitted.length ? "orange" : "slate"), category: "review" })}
    <section class="ep-card tp-callout">
      ${epIconBadge("check", "purple")}
      <div><h3>Assessment attempts</h3><p>${attempts ? `${plural(attempts, "attempt")} ${attempts === 1 ? "is" : "are"} waiting for your decision.` : "No assessment attempts are waiting for your decision."}</p></div>
      <a class="ep-button ep-button-primary" href="#marking-queue">Open marking queue ${icon("arrow")}</a>
    </section>`;
}

async function teachingStudio(role) {
  const [rosterData, coursesData, schoolworkData, taught] = await Promise.all([
    window.edupilotApi.request("/api/learning/roster"),
    window.edupilotApi.request("/api/schoolwork/courses"),
    window.edupilotApi.request("/api/schoolwork?kind=assignment"),
    loadTeacherLearners(),
  ]);
  const roster = rosterData.roster;
  const courses = coursesData.courses.filter((course) => course.enrolled_learners > 0);
  const learners = uniqueLearners(roster);
  const assignments = [...new Map(schoolworkData.items.map((item) => [item.id, item])).values()];
  const submitted = schoolworkData.items.filter((item) => item.submission_status === "submitted");
  const courseOptions = courses.map((course) =>
    `<option value="${escapeHtml(course.id)}">${escapeHtml(course.title)} · ${escapeHtml(course.subject)} · ${plural(course.enrolled_learners, "learner")}</option>`).join("");
  const learnerOptions = learners.map((learner) =>
    `<option value="${escapeHtml(learner.learner_id)}" data-course-id="${escapeHtml(learner.course_id)}">${escapeHtml(learner.learner_name)} · ${escapeHtml(learner.course_title)}</option>`).join("");
  const guardianCourseOptions = courses.map((course) =>
    `<option value="${escapeHtml(course.id)}" ${String(course.id) === String(learners[0]?.course_id) ? "selected" : ""}>${escapeHtml(course.title)} · ${escapeHtml(course.subject)}</option>`).join("");
  const assignmentRows = assignments.map((item) => {
    const count = schoolworkData.items.filter((row) => row.id === item.id && row.submission_id).length;
    return record({
      title: item.title, detail: `${item.course_title} · due ${window.appShared.formatSchoolworkDate(item.due_at)}`, iconName: "clipboard", tone: "purple",
      badge: epBadge(plural(count, "submission"), count ? "blue" : "slate"),
    });
  }).join("");
  const createAssignment = courses.length
    ? panel("Publish an assignment", `<p class="ep-caption">Learners enrolled in the course get it, and their parents are told in the app.</p>
        <form class="ep-form" data-form="schoolwork-create" data-kind="assignment"><div class="ep-fields">
          ${field("Course", `<select name="courseId" required>${courseOptions}</select>`)}
          ${field("Assignment title", '<input name="title" maxlength="180" required>')}
          ${field("Instructions", '<textarea name="description" rows="3" maxlength="4000"></textarea>')}
          ${field("Due date and time", '<input name="dueAt" type="datetime-local" required>')}
          ${field("Maximum points", '<input name="maxScore" type="number" min="1" max="1000" value="100" required>')}
          ${field("Rubric · one criterion per line as criterion | points", '<textarea name="rubricCriteria" rows="3" placeholder="Accuracy | 60&#10;Explanation | 40"></textarea>', "Points must add up to the maximum. Leave it empty for one overall-quality criterion.")}
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Publish assignment ${icon("arrow")}</button></div></form>`,
      { category: "assignment" })
    : `<section class="ep-card ep-message"><h2>No course is ready for assignments</h2><p>Published courses assigned to you, with enrolled learners, appear here.</p></section>`;
  const guardianForm = learners.length && reviewerRoles.includes(role)
    ? panel("Message a learner's parents", `<p class="ep-caption">It goes in the app to the learner's linked parents only. No email or SMS is sent.</p>
        <form class="ep-form" data-form="educator-guardian-message"><div class="ep-fields">
          ${field("Learner", `<select name="learnerId" required>${learnerOptions}</select>`)}
          ${field("Course", `<select name="courseId" data-educator-guardian-course required>${guardianCourseOptions}</select>`)}
          ${field("Message", '<textarea name="message" rows="4" maxlength="500" required></textarea>')}
        </div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Send to parents ${icon("send")}</button></div></form>`,
      { category: "message" })
    : "";
  return `${noticeLine("Assignments and submissions come from your courses. Your learners include connected families too. Publishing an assignment or giving feedback tells learners and their parents in the app.")}
    <div class="ep-grid ep-stats">
      ${epStat({ value: `${taught.length}`, label: taught.length === 1 ? "Learner" : "Learners", iconName: "users", tone: "teal" })}
      ${epStat({ value: `${assignments.length}`, label: "Published assignments", iconName: "clipboard", tone: "purple" })}
      ${epStat({ value: `${submitted.length}`, label: "Submissions to review", iconName: "clipboard-check", tone: "orange" })}
    </div>
    <section class="ep-panel">${window.appShared.panelHeader("Teaching actions", "", "actions")}
      <div class="ep-grid ep-grid-3 tp-actions">
        ${epActionCard({ title: "Learner plans", text: "Plan the subjects families gave you.", iconName: "target", tone: "teal", href: "#teach-learner-plans", linkLabel: "Open plans" })}
        ${epActionCard({ title: "New course", text: "Build a course for a subject you teach. An admin publishes it.", iconName: "book-open", tone: "blue", href: "#academic-studio", linkLabel: "Open Course authoring" })}
        ${epActionCard({ title: "Schedule a class", text: "Set up a live class for learners.", iconName: "video", tone: "purple", href: "#tutor-scheduling", linkLabel: "Open classes" })}
      </div>
    </section>
    <div class="${guardianForm ? "ep-split ep-panel-grid" : ""}">${createAssignment}${guardianForm}</div>
    <div class="ep-split ep-panel-grid">
      ${panel("Your learners", `<div class="ep-record-list">${taught.map(learnerSummary).join("") || emptyLine("No learners yet. Families connect with you from Find teachers.")}</div>`,
        { action: taught.length ? pillLink("tutor-roster", "All learners") : "", category: "learners" })}
      ${panel("Published assignments", `<div class="ep-record-list">${assignmentRows || emptyLine("Assignments you publish appear here.")}</div>`,
        { action: assignments.length ? pillLink("assignments-hub", "Assignment hub") : "", category: "assignment" })}
    </div>
    ${panel("Written work awaiting feedback", submitted.length ? schoolworkList(submitted, role) : emptyLine("No submitted written work is waiting for feedback."),
      { action: submitted.length ? pillLink("rubric-workspace", "Rubric review") : "", category: "review" })}`;
}

async function assessmentDesign(userId) {
  const [blueprintData, questionsData, reviewersData, coursesData] = await Promise.all([
    window.edupilotApi.request("/api/academy/assessment-blueprints"),
    window.edupilotApi.request("/api/academy/questions"),
    window.edupilotApi.request("/api/academy/operations/reviewers"),
    window.edupilotApi.request("/api/academy/operations/courses"),
  ]);
  const approvedQuestions = questionsData.questions.filter((question) => question.status === "approved");
  const courses = coursesData.courses || [];
  const reviewers = reviewersData.reviewers.filter((reviewer) => String(reviewer.id) !== String(userId));
  const blueprints = blueprintData.blueprints;
  const missing = [
    !courses.length && "a published course",
    !approvedQuestions.length && "approved questions",
    !reviewers.length && "another reviewer",
  ].filter(Boolean);
  const createBlueprint = missing.length
    ? `<div class="tp-missing">${epIconBadge("info", "orange")}<p>To create a blueprint you need ${escapeHtml(missing.join(", ").replace(/, ([^,]*)$/, " and $1"))}.${!approvedQuestions.length ? ` Questions are written in the ${pillLink("question-editor", "question editor")} and approved by a reviewer.` : ""}</p></div>`
    : opsForm("create-blueprint", "", `
        ${field("Published course", `<select name="courseId" required>${options(courses, "id", (course) => `${course.title} · ${course.subject} · ${course.grade}`, "Choose a course")}</select>`)}
        ${field("Assessment title", '<input name="title" maxlength="180" required>')}
        ${field("Type", '<select name="kind"><option value="practice">Practice</option><option value="assessment">Assessment</option></select>')}
        ${field("Version", '<input name="version" type="number" min="1" max="1000" value="1" required>')}
        <fieldset class="tp-questions"><legend>Approved questions <small>choose 1 to 50</small></legend>
          <div class="tp-question-list">${approvedQuestions.map((question) => `<label class="ep-check"><input type="checkbox" name="questionIds" value="${escapeHtml(question.id)}"><span><strong>${escapeHtml(question.prompt)}</strong><small>${escapeHtml(`${question.subject} · ${question.grade} · ${question.difficulty}`)}</small></span></label>`).join("")}</div>
        </fieldset>
        ${field("Independent reviewer", `<select name="reviewerId" required>${options(reviewers, "id", (item) => `${item.name} · ${item.role}`, "Choose a reviewer")}</select>`, "Someone other than you checks it before it can be released.")}`,
      "Save blueprint draft", { primary: true });
  const records = blueprints.map((item) => {
    let controls = "";
    if (["draft", "rejected"].includes(item.status) && String(item.created_by) === String(userId)) {
      controls = opsForm("submit-blueprint", item.id, "", "Submit for review", { primary: true });
    } else if (item.status === "in_review" && String(item.assigned_reviewer) === String(userId)) {
      controls = opsForm("review-blueprint", item.id, `
        ${field("Decision", '<select name="decision"><option value="approved">Approve</option><option value="rejected">Return for changes</option></select>')}
        ${field("Review note", '<textarea name="reviewerNote" rows="2" maxlength="2000" required></textarea>')}`, "Save review", { primary: true });
    } else if (item.status === "approved" && !item.assessment_id) {
      controls = opsForm("publish-blueprint", item.id, field("Release note", '<input name="releaseNote" maxlength="1000" required>'), "Publish assessment", { primary: true });
    }
    const notes = [
      item.reviewer_note && `<p class="tp-note">${icon("message")}<span><b>Review note:</b> ${escapeHtml(item.reviewer_note)}</span></p>`,
      item.release_note && `<p class="tp-note">${icon("send")}<span><b>Release note:</b> ${escapeHtml(item.release_note)}</span></p>`,
    ].filter(Boolean).join("");
    return `<article class="ep-item-card tp-blueprint">
      <div class="tp-blueprint-head"><div class="tp-badges">${epBadge(item.course_title, "blue", "book-open")}${epBadge(item.kind === "assessment" ? "Assessment" : "Practice", "purple")}${epBadge(`v${item.version}`, "slate")}</div>${item.assessment_id ? epBadge("Released", "green", "circle-check") : statusBadge(item.status)}</div>
      <h3>${escapeHtml(item.title)}</h3>
      <p class="ep-caption">${plural(item.question_ids.length, "approved question")} · by ${escapeHtml(item.author_name)}${item.reviewer_name ? ` · reviewer ${escapeHtml(item.reviewer_name)}` : ""}</p>
      ${notes}
      ${item.assessment_id ? `<a class="ep-pill-link tp-released" href="#courses">In the course now ${icon("arrow")}</a>` : ""}
      ${controls}
    </article>`;
  }).join("");
  const count = (test) => blueprints.filter(test).length;
  return `${noticeLine("A released blueprint becomes a real assessment for learners enrolled in the course. Someone other than the author reviews it first. Approval is inside this academy only; it isn't board certification.")}
    <div class="ep-grid ep-stats">
      ${epStat({ value: `${count((item) => ["draft", "rejected"].includes(item.status))}`, label: "Drafts", iconName: "file", tone: "blue" })}
      ${epStat({ value: `${count((item) => item.status === "in_review")}`, label: "In review", iconName: "clock", tone: "orange" })}
      ${epStat({ value: `${count((item) => item.status === "approved" && !item.assessment_id)}`, label: "Ready to release", iconName: "circle-check", tone: "teal" })}
      ${epStat({ value: `${count((item) => item.assessment_id)}`, label: "Released", iconName: "send", tone: "purple" })}
    </div>
    ${panel("Create an assessment blueprint", createBlueprint, { category: "assessment" })}
    ${panel("Blueprints", records ? `<div class="ep-stack">${records}</div>` : emptyLine("No assessment blueprints yet."), { action: epBadge(plural(blueprints.length, "blueprint"), "blue"), category: "assessment" })}`;
}

/* ---------- page ---------- */

export async function renderTeacherScreen(route) {
  const app = document.querySelector("#app");
  const account = currentApiUser();
  const title = screenTitle(route, account?.role);
  let subtitle = subtitles[route];
  if (!account) {
    app.innerHTML = window.appShared.renderShell(epPage(`<section class="ep-card ep-gate">${epIconBadge("lock")}<h2>Sign in to continue</h2><p>Your courses, learners and reviews are available after you sign in.</p><a class="ep-button ep-button-primary" href="#login">Sign in</a></section>`), title, subtitle);
    return;
  }
  app.innerHTML = window.appShared.renderShell(window.appShared.renderLoadingPanel("Loading…"), title, subtitle);
  try {
    let content;
    if (route === "tutor-dashboard") content = await dashboard(account.role);
    else if (route === "tutor-roster") content = await roster();
    else if (route === "rubric-workspace") content = await rubricReview(account.role);
    else if (route === "educator-studio") content = await teachingStudio(account.role);
    else if (route === "assessment-studio" || route === "assessment-blueprint") content = await assessmentDesign(account.id);
    else if (route === "tutor-scheduling") {
      const page = await classes();
      if (window.location.hash.slice(1) !== route) return;
      if (!page.content) throw new Error("The class schedule couldn't be loaded.");
      app.innerHTML = window.appShared.renderShell(page.content, title, page.subtitle || subtitle);
      return;
    }
    if (window.location.hash.slice(1) !== route) return;
    app.innerHTML = window.appShared.renderShell(epPage(content), title, subtitle);
  } catch (error) {
    if (window.location.hash.slice(1) !== route) return;
    subtitle = "SOMETHING WENT WRONG";
    app.innerHTML = window.appShared.renderShell(epPage(`<section class="ep-card ep-gate">${epIconBadge("info", "orange")}<h2>This page couldn't load</h2><p role="alert">${escapeHtml(error.message)}</p><button class="ep-button ep-button-secondary" type="button" data-action="reload-workspace">Try again</button></section>`), title, subtitle);
  }
}
