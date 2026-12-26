// Course authoring (#academic-studio), portal audit Phase 5.
//   Teachers, tutors and content authors build a draft (blank, or from the
//   curriculum library), add lessons and checks, then send it for review.
//   Admins and content reviewers approve and publish, or send it back with a
//   comment; the author is told either way. Admins can also publish directly.
// API: academy-course-routes.js and the /api/learning/courses endpoints in server.js.
// Clicks and forms are handled by handleCourseAuthoringClick / handleCourseAuthoringForm,
// called from client/pages/student.js. Styles: ca-* in client/styles/course-authoring.css.
import { icon, escapeHtml } from "../utils.js";
import { currentApiUser } from "../session.js";
import { epBadge, epEmptyState, epRecord } from "../components/ui-kit.js";

export const AUTHOR_COURSE_KEY = "edupilotLearningAuthorCourseId";

const role = () => currentApiUser()?.role || sessionStorage.getItem("edupilotRole") || "";
const api = (url, options) => window.edupilotApi.request(url, options);
const gradeName = (code) => (code === "kg" ? "KG" : String(code || "").replace(/^class-(\d+)$/, "Class $1"));
const panel = (title, body, action = "", iconTitle = title) =>
  `<section class="ep-panel">${window.appShared.panelHeader(title, action, iconTitle)}<div class="ep-card ep-panel-body">${body}</div></section>`;

function stateBadge(course) {
  if (course.status === "published") return epBadge("Published", "green", "circle-check");
  if (course.review_state === "submitted") return epBadge("Waiting for review", "blue", "clock");
  if (course.review_state === "changes_requested") return epBadge("Needs changes", "orange", "refresh");
  return epBadge("Draft", "slate");
}

function libraryForm(subjects) {
  if (!subjects.length) return '<p class="ep-empty-line">No library subjects are switched on for your organization.</p>';
  const groups = new Map();
  for (const subject of subjects) {
    const key = `${subject.board} · ${gradeName(subject.gradeCode)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(subject);
  }
  const ready = subjects.filter((subject) => subject.chapters > 0).length;
  return `<form class="ep-form ca-start" data-form="learning-course-from-library">
    <p>Pick a subject: each chapter of its textbook becomes a lesson with the chapter's topics and objectives. You then add checks and your own explanations.</p>
    <div class="ep-fields">
      <label class="ep-field"><span>Library subject</span><select name="subjectId" required><option value="">Choose board, class and subject</option>
        ${[...groups.entries()].map(([label, items]) => `<optgroup label="${escapeHtml(label)}">${items.map((subject) => `<option value="${escapeHtml(subject.id)}" ${subject.chapters ? "" : "disabled"}>${escapeHtml(subject.name)}${subject.chapters ? ` · ${subject.chapters} chapters` : " · no chapters yet"}</option>`).join("")}</optgroup>`).join("")}
      </select></label>
      <label class="ep-field"><span>Textbook medium</span><select name="medium"><option>English</option><option>Urdu</option><option>Sindhi</option></select></label>
      <label class="ep-field"><span>Course title <em class="ep-optional">Optional</em></span><input name="title" maxlength="180" placeholder="e.g. General Science · Class 5"></label>
    </div>
    ${ready ? "" : '<p class="ca-hint">' + icon("info") + "No library subject has chapters yet. Chapters are added in the curriculum library; until then, start a blank course.</p>"}
    <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit" ${ready ? "" : "disabled"}>Build the draft ${icon("arrow")}</button></div>
  </form>`;
}

function blankForm() {
  return `<form class="ep-form ca-start" data-form="learning-course-create">
    <p>Write your own lessons from scratch.</p>
    <div class="ep-fields">
      <label class="ep-field"><span>Title</span><input name="title" maxlength="180" required placeholder="e.g. Fractions made simple"></label>
      <label class="ep-field"><span>Subject</span><input name="subject" maxlength="100" required></label>
      <label class="ep-field"><span>Class</span><input name="grade" maxlength="80" required placeholder="e.g. Class 5"></label>
      <label class="ep-field"><span>Board or curriculum</span><input name="curriculum" maxlength="180" required placeholder="e.g. Sindh (STBB / BSEK)"></label>
      <label class="ep-field ca-wide"><span>Description <em class="ep-optional">Optional</em></span><textarea name="description" rows="2" maxlength="1200"></textarea></label>
      <label class="ep-field"><span>Course code <em class="ep-optional">Optional</em></span><input name="courseCode" maxlength="64" placeholder="Made for you if left empty"></label>
    </div>
    <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Create blank draft ${icon("arrow")}</button></div>
  </form>`;
}

export function questionBlock(number) {
  const letters = ["A", "B", "C", "D"];
  return `<fieldset class="ca-question" data-ca-question>
    <legend>Question ${number}</legend>
    <label class="ep-field ca-wide"><span>Question</span><textarea data-q="prompt" rows="2" maxlength="1000"></textarea></label>
    <div class="ca-choices">${letters.map((letter) => `<label class="ep-field"><span>Choice ${letter}</span><input data-q="choice" maxlength="500"></label>`).join("")}</div>
    <div class="ep-fields">
      <label class="ep-field"><span>Correct choice</span><select data-q="answer">${letters.map((letter, index) => `<option value="${index}">${letter}</option>`).join("")}</select></label>
      <label class="ep-field"><span>Skill it checks</span><input data-q="objective" maxlength="240" placeholder="e.g. Adds fractions with the same denominator"></label>
      <label class="ep-field ca-wide"><span>Explanation <em class="ep-optional">Optional</em></span><input data-q="explanation" maxlength="2000" placeholder="Shown to the learner after they answer"></label>
    </div>
  </fieldset>`;
}

function checkForm(course, bank, lessons) {
  const approved = bank.filter((question) => question.status === "approved");
  return `<form class="ep-form ca-check" data-form="learning-assessment-create" data-course-id="${escapeHtml(course.id)}">
    <div class="ep-fields">
      <label class="ep-field"><span>Check title</span><input name="title" maxlength="180" required placeholder="e.g. Chapter 1 practice"></label>
      <label class="ep-field"><span>Type</span><select name="kind"><option value="practice">Practice · learners try as often as they like</option><option value="diagnostic">Starting check · shows what they know, never graded</option><option value="assessment">Assessment · reviewed by the teacher</option></select></label>
      ${lessons.length ? `<label class="ep-field"><span>For lesson <em class="ep-optional">Optional</em></span><select name="lessonId"><option value="">Whole course</option>${lessons.map((lesson) => `<option value="${escapeHtml(lesson.id)}">${lesson.sequence_number}. ${escapeHtml(lesson.title)}</option>`).join("")}</select></label>` : ""}
    </div>
    <div class="ca-source" role="radiogroup" aria-label="Where the questions come from">
      <label class="ca-source-option"><input type="radio" name="source" value="write" checked data-ca-source><span>Write questions</span></label>
      <label class="ca-source-option"><input type="radio" name="source" value="bank" data-ca-source ${approved.length ? "" : "disabled"}><span>Use the question bank${approved.length ? ` · ${approved.length} approved` : " · none approved yet"}</span></label>
    </div>
    <div class="ca-write" data-ca-write>${questionBlock(1)}
      <button class="ep-button ep-button-quiet cl-small" type="button" data-action="add-learning-question">${icon("plus")}Add another question</button></div>
    ${approved.length ? `<div class="ca-bank" data-ca-bank hidden><p class="ep-caption">Tick the questions to use, in the order you want them.</p><div class="ca-bank-list">${approved.map((question) => `<label class="ca-bank-item"><input type="checkbox" name="questionIds" value="${escapeHtml(question.id)}"><span><strong>${escapeHtml(question.prompt)}</strong><small>${escapeHtml([question.subject, question.grade, question.topic].filter(Boolean).join(" · "))}</small></span></label>`).join("")}</div></div>` : ""}
    <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-primary" type="submit">Save check ${icon("arrow")}</button></div>
  </form>`;
}

function lessonForm(course, nextSequence) {
  return `<form class="ep-form" data-form="learning-lesson-create" data-course-id="${escapeHtml(course.id)}">
    <div class="ep-fields">
      <label class="ep-field"><span>Lesson number</span><input type="number" name="sequence" min="1" step="1" value="${nextSequence}" required></label>
      <label class="ep-field"><span>Lesson title</span><input name="title" maxlength="180" required></label>
      <label class="ep-field"><span>Minutes</span><input type="number" name="estimatedMinutes" min="1" max="240" value="30" required></label>
      <label class="ep-field ca-wide"><span>Short summary <em class="ep-optional">Optional</em></span><input name="summary" maxlength="1000"></label>
      <label class="ep-field ca-wide"><span>What the learner will be able to do · one per line</span><textarea name="objectives" rows="3"></textarea></label>
      <label class="ep-field ca-wide"><span>Lesson text</span><textarea name="content" rows="8" maxlength="20000" required placeholder="Explain the idea, give an example, then a short task."></textarea></label>
    </div>
    <details class="ep-disclosure"><summary>Source details (optional)</summary><div class="ep-fields">
      <label class="ep-field"><span>Source title or publisher</span><input name="sourceLabel" maxlength="180"></label>
      <label class="ep-field"><span>Source link · https only</span><input name="sourceUrl" type="url" maxlength="1000" placeholder="https://..."></label>
      <label class="ep-field"><span>Edition</span><input name="sourceEdition" maxlength="160"></label>
      <label class="ep-field"><span>Page or section</span><input name="sourcePage" maxlength="120"></label>
      <label class="ep-field"><span>Rights or licence</span><input name="licenseReference" maxlength="1000"></label>
      <label class="ep-field"><span>Notes</span><input name="provenanceNote" maxlength="1200"></label>
    </div></details>
    <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Save lesson ${icon("arrow")}</button></div>
  </form>`;
}

function managePanel(course, detail, { bank, staff, isAdmin, isReviewer }) {
  const lessons = detail.lessons || [];
  const checks = detail.assessments || [];
  const mine = Number(course.created_by) === Number(currentApiUser()?.id);
  const editable = course.status === "draft" && (mine || isAdmin);
  const reviewingOnly = !mine && !isAdmin && isReviewer;
  const ready = lessons.length > 0 && checks.length > 0;
  const kindLabel = { diagnostic: "Starting check", practice: "Practice", assessment: "Assessment" };
  const action = course.status !== "draft" ? ""
    : isAdmin ? `<button class="ep-button ep-button-primary" type="button" data-action="publish-learning-course" data-course-id="${escapeHtml(course.id)}" ${ready ? "" : "disabled"}>Publish ${icon("arrow")}</button>`
      : mine ? `<button class="ep-button ep-button-primary" type="button" data-action="submit-learning-course" data-course-id="${escapeHtml(course.id)}" ${ready && course.review_state !== "submitted" ? "" : "disabled"}>${course.review_state === "submitted" ? "Waiting for review" : "Send for review"} ${icon("arrow")}</button>` : "";
  const readiness = course.status === "draft" && !reviewingOnly
    ? `<p class="ca-hint">${icon(ready ? "circle-check" : "info")}${ready ? (isAdmin ? "Ready to publish." : course.review_state === "submitted" ? "An admin is reviewing this course. You'll get a notification." : "Ready. Send it for review and an admin will publish it.") : "Add at least one lesson and one check before it can be published."}</p>` : "";
  return `<section class="ep-panel ca-manage">${window.appShared.panelHeader(course.title, stateBadge(course), "course")}<div class="ep-card ep-panel-body">
    <p class="ca-meta">${escapeHtml([course.subject, course.grade, course.curriculum].filter(Boolean).join(" · "))}${course.content_origin ? ` · ${escapeHtml(course.content_origin)}` : ""}</p>
    ${course.review_state === "changes_requested" && course.review_note ? `<div class="ep-notice ep-notice-line ep-tone-orange">${icon("message")}<span><strong>Reviewer's comment:</strong> ${escapeHtml(course.review_note)}</span></div>` : ""}
    ${readiness}
    <div class="ca-columns">
      <div><h3>Lessons · ${lessons.length}</h3><div class="ep-record-list">${lessons.map((lesson) => epRecord({ title: `${lesson.sequence_number}. ${lesson.title}`, detail: `${lesson.estimated_minutes} min${lesson.objectives?.length ? ` · ${lesson.objectives.length} objectives` : ""}`, iconName: "file", tone: "blue" })).join("") || '<p class="ep-empty-line">No lessons yet.</p>'}</div></div>
      <div><h3>Checks · ${checks.length}</h3><div class="ep-record-list">${checks.map((check) => epRecord({ title: check.title, detail: kindLabel[check.kind] || check.kind, iconName: "clipboard-check", tone: "purple", badge: check.status === "published" ? "Published" : "Draft", badgeTone: check.status === "published" ? "green" : "slate" })).join("") || '<p class="ep-empty-line">No checks yet.</p>'}</div></div>
    </div>
    ${action ? `<div class="ep-actions ca-actions">${action}</div>` : ""}
    ${editable ? `<details class="ep-disclosure ca-add" ${lessons.length ? "" : "open"}><summary>${icon("plus")}Add a lesson</summary>${lessonForm(course, (lessons.at(-1)?.sequence_number || 0) + 1)}</details>
      <details class="ep-disclosure ca-add" ${lessons.length && !checks.length ? "open" : ""}><summary>${icon("plus")}Add a check</summary>${checkForm(course, bank, lessons)}</details>` : ""}
    ${isAdmin ? `<form class="ep-form ca-staff" data-form="learning-staff-assign" data-course-id="${escapeHtml(course.id)}"><div class="ep-fields"><label class="ep-field"><span>Add a teacher to this course</span><select name="staffUserId" required><option value="">Choose a teacher or tutor</option>${staff.map((person) => `<option value="${person.id}">${escapeHtml(person.name)} · ${escapeHtml(person.role)}</option>`).join("")}</select></label></div><div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p><button class="ep-button ep-button-secondary" type="submit">Add teacher</button></div></form>` : ""}
  </div></section>`;
}

function reviewQueue(queue) {
  if (!queue.length) return "";
  return panel(`Waiting for your review · ${queue.length}`, `<div class="ca-review-list">${queue.map((course) => `<article class="ca-review" data-ca-review="${escapeHtml(course.id)}">
      <header><div><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml([course.subject, course.grade, course.curriculum].filter(Boolean).join(" · "))}</small></div>${epBadge(`${course.lessons} ${course.lessons === 1 ? "lesson" : "lessons"} · ${course.assessments} ${course.assessments === 1 ? "check" : "checks"}`, "blue")}</header>
      <p class="ca-meta">By ${escapeHtml(course.author_name)} · sent ${new Date(course.submitted_at).toLocaleString()}</p>
      <label class="ep-field"><span>Comment for the author <em class="ep-optional">Needed to send back</em></span><textarea data-ca-note rows="2" maxlength="1000"></textarea></label>
      <div class="ep-actions">
        <button class="ep-button ep-button-secondary" type="button" data-action="select-author-course" data-course-id="${escapeHtml(course.id)}">${icon("eye")}Look inside</button>
        <button class="ep-button ep-button-quiet" type="button" data-action="review-learning-course" data-decision="changes" data-course-id="${escapeHtml(course.id)}">Send back</button>
        <button class="ep-button ep-button-primary" type="button" data-action="review-learning-course" data-decision="approve" data-course-id="${escapeHtml(course.id)}">Approve and publish</button>
      </div></article>`).join("")}</div>`, "", "review");
}

export async function renderCourseAuthoring() {
  const current = role();
  const isAdmin = ["admin", "system"].includes(current);
  const isReviewer = ["admin", "system", "content"].includes(current);
  const [coursesData, queueData, libraryData, staffData, bankData] = await Promise.all([
    api("/api/learning/courses"),
    isReviewer ? api("/api/learning/course-reviews").catch(() => ({ courses: [] })) : { courses: [] },
    api("/api/learning/library-subjects").catch(() => ({ subjects: [] })),
    isAdmin ? api("/api/learning/staff").catch(() => ({ staff: [] })) : { staff: [] },
    api("/api/academy/questions").catch(() => ({ questions: [] })),
  ]);
  const me = Number(currentApiUser()?.id);
  // HOME-<id> and LP-HW-<id> are hidden holders for homework set from the Teach section and lesson plans.
  const courses = coursesData.courses.filter((course) => !/^(HOME|LP-HW)-\d+$/.test(course.course_code || "") && (isAdmin || Number(course.created_by) === me));
  const queue = queueData.courses;
  const selectedId = sessionStorage.getItem(AUTHOR_COURSE_KEY);
  const selected = courses.find((course) => course.id === selectedId) || queue.find((course) => course.id === selectedId);
  let manage = "";
  if (selected) {
    const detail = await api(`/api/learning/courses/${encodeURIComponent(selected.id)}`).catch(() => null);
    if (detail) manage = managePanel({ ...detail.course, ...selected, status: detail.course.status, review_state: detail.course.review_state, review_note: detail.course.review_note, created_by: detail.course.created_by }, detail, { bank: bankData.questions, staff: staffData.staff, isAdmin, isReviewer });
  }
  const intro = isAdmin
    ? "Build courses from the curriculum library or from scratch, publish them, and approve teachers' drafts. Publishing makes a course available to learners in your organization; it isn't an official board approval."
    : current === "content"
      ? "Write course drafts and review other authors' drafts. Someone other than the author publishes each course."
      : "Write a course for a subject you teach. When it has lessons and at least one check, send it for review. Once an admin publishes it, you're added as its teacher.";
  const list = courses.length
    ? `<div class="ca-course-list">${courses.map((course) => `<article class="ca-course ${course.id === selectedId ? "is-selected" : ""}">
        <div><strong>${escapeHtml(course.title)}</strong><small>${escapeHtml([course.subject, course.grade].filter(Boolean).join(" · "))} · ${Number(course.lesson_count) || 0} published lessons</small></div>
        ${stateBadge(course)}
        <span class="ca-course-actions"><button class="ep-button ep-button-secondary cl-small" type="button" data-action="select-author-course" data-course-id="${escapeHtml(course.id)}">${course.status === "draft" ? "Open draft" : "Open"}</button>
        ${isAdmin && course.status === "published" ? `<button class="ep-button ep-button-quiet cl-small" type="button" data-action="toggle-learning-public-course" data-course-id="${escapeHtml(course.id)}" data-public-listing="${course.public_listing}">${course.public_listing ? "Remove from public site" : "Show on public site"}</button>` : ""}</span>
      </article>`).join("")}</div>`
    : epEmptyState({ title: "No courses yet", text: "Start one below, from the curriculum library or from scratch." });
  return `<div class="ep-notice ep-notice-line ep-tone-blue">${icon("help")}<span>${intro}</span></div>
    ${reviewQueue(queue)}
    ${manage}
    ${panel(isAdmin ? "Courses" : "Your courses", list, "", "course")}
    <div class="ca-start-grid">
      ${panel("Build from the curriculum library", libraryForm(libraryData.subjects), "", "layers")}
      ${panel("Start a blank course", blankForm(), "", "plus")}
    </div>`;
}

// Reads the "Write questions" blocks into API questions. Throws a readable error.
function writtenQuestions(form) {
  const blocks = [...form.querySelectorAll("[data-ca-question]")];
  const questions = [];
  blocks.forEach((block, index) => {
    const read = (name) => String(block.querySelector(`[data-q="${name}"]`)?.value || "").trim();
    const prompt = read("prompt");
    const raw = [...block.querySelectorAll('[data-q="choice"]')].map((input) => input.value.trim());
    if (!prompt && raw.every((choice) => !choice)) return;
    const answer = Number(read("answer"));
    if (!prompt) throw new Error(`Question ${index + 1}: write the question.`);
    if (raw.filter(Boolean).length < 2) throw new Error(`Question ${index + 1}: give at least two choices.`);
    if (!raw[answer]) throw new Error(`Question ${index + 1}: the correct choice is empty.`);
    const objective = read("objective");
    if (!objective) throw new Error(`Question ${index + 1}: say which skill it checks.`);
    const choices = raw.filter(Boolean);
    questions.push({ prompt, choices, answerIndex: choices.indexOf(raw[answer]), explanation: read("explanation"), objective });
  });
  if (!questions.length) throw new Error("Write at least one question.");
  return questions;
}

export async function handleCourseAuthoringClick(button, action) {
  const courseId = button.dataset.courseId;
  if (action === "add-learning-question") {
    const host = button.closest("[data-ca-write]");
    const count = host.querySelectorAll("[data-ca-question]").length;
    if (count >= 50) return true;
    button.insertAdjacentHTML("beforebegin", questionBlock(count + 1));
    host.querySelectorAll("[data-ca-question]")[count]?.querySelector("textarea")?.focus();
    return true;
  }
  if (action === "submit-learning-course") {
    const result = await api(`/api/learning/courses/${encodeURIComponent(courseId)}/submit`, { method: "POST" });
    window.appShared.showDemoToast(result.message);
    window.render();
    return true;
  }
  if (action === "review-learning-course") {
    const note = String(button.closest("[data-ca-review]")?.querySelector("[data-ca-note]")?.value || "").trim();
    const decision = button.dataset.decision;
    if (decision === "changes" && note.length < 3) {
      window.appShared.showDemoToast("Write a comment saying what needs to change.");
      button.closest("[data-ca-review]")?.querySelector("[data-ca-note]")?.focus();
      return true;
    }
    const result = await api(`/api/learning/courses/${encodeURIComponent(courseId)}/review`, { method: "POST", body: JSON.stringify({ decision, note }) });
    if (sessionStorage.getItem(AUTHOR_COURSE_KEY) === courseId && decision === "changes") sessionStorage.removeItem(AUTHOR_COURSE_KEY);
    window.appShared.showDemoToast(result.message);
    window.render();
    return true;
  }
  return false;
}

// Returns undefined when the form isn't one of these; otherwise handles it (and throws on error).
export async function handleCourseAuthoringForm(form, values) {
  if (form.dataset.form === "learning-course-from-library") {
    const result = await api("/api/learning/courses/from-library", {
      method: "POST",
      body: JSON.stringify({ subjectId: values.get("subjectId"), medium: values.get("medium"), title: String(values.get("title") || "").trim() }),
    });
    sessionStorage.setItem(AUTHOR_COURSE_KEY, result.course.id);
    window.appShared.showDemoToast(result.message);
    window.render();
    return true;
  }
  if (form.dataset.form === "learning-assessment-create") {
    const fromBank = values.get("source") === "bank";
    const body = { title: String(values.get("title") || "").trim(), kind: values.get("kind"), lessonId: values.get("lessonId") || null };
    if (fromBank) {
      body.questionIds = values.getAll("questionIds");
      if (!body.questionIds.length) throw new Error("Tick at least one question from the bank.");
    } else {
      body.questions = writtenQuestions(form);
    }
    await api(`/api/learning/courses/${encodeURIComponent(form.dataset.courseId)}/assessments`, { method: "POST", body: JSON.stringify(body) });
    window.appShared.showDemoToast("Check saved to the draft. Learners never see the correct answers before they submit.");
    window.render();
    return true;
  }
  return undefined;
}

// "Write questions" / "Use the question bank" switch.
document.addEventListener("change", (event) => {
  const radio = event.target.closest?.("[data-ca-source]");
  if (!radio) return;
  const form = radio.closest("form");
  const bank = radio.value === "bank";
  form.querySelector("[data-ca-write]")?.toggleAttribute("hidden", bank);
  form.querySelector("[data-ca-bank]")?.toggleAttribute("hidden", !bank);
});
