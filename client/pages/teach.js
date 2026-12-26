// Teach my children (Parent portal → Teach) and the views around it.
//   Parent:  teach-today, teach-setup, teach-plan, teach-timetable, teach-work,
//            teach-portfolio, teach-checks, teach-reports, teach-help
//   Teacher: teach-shared (plans and reports families shared)
//   Admin / Super Admin: teach-help-admin (help requests sent to the academy team)
//   Child:   teach-my-checks (starting-check quizzes from the parent)
// Server: /api/teach (home-teaching-routes.js).
import { icon, escapeHtml } from "../utils.js";
import { epBadge, epEmptyState, epStat } from "../components/ui-kit.js";
import {
  api, toast, currentRoute, role, teachShell, hero, messageCard, errorCard, loading, modalFrame, setModal, closeModal, setStatus,
  loadLearners, forgetLearners, chosenLearner, chooseLearner, learnerPicker, noTaughtChildren,
  goalBadge, levelBadge, formatDay, formatWhen, formatTime, minutesText, todayKey, formObject, busy,
} from "../components/teach-common.js";
import { planRoutes, renderPlanPage, learningPlanDocument, lessonDoneModal, logActivityModal, quickLessonModal } from "./teach-plan.js";
import { recordRoutes, renderRecordsPage, renderReportBody, reportDocument } from "./teach-records.js";
import { registerDownload, downloadButton } from "../components/document-download.js";

const ownRoutes = new Set(["teach-today", "teach-setup", "teach-help", "teach-shared", "teach-help-admin", "teach-my-checks"]);
export const teachRoutes = new Set([...ownRoutes, ...planRoutes, ...recordRoutes]);

// Old Home School screens now open their Teach replacement.
export const legacyTeachRoutes = {
  "home-parent-dashboard": "teach-today",
  "home-onboarding": "teach-setup",
  "home-consents": "teach-setup",
  "home-baseline": "teach-checks",
  "home-ilp": "teach-plan",
  "home-calendar": "teach-timetable",
  "home-portfolio": "teach-portfolio",
  "home-reports": "teach-reports",
  "home-mentor": "teach-help",
};

const titles = {
  "teach-today": ["Today", "TEACH · YOUR HOME SCHOOL TODAY"],
  "teach-setup": ["Home-school setup", "TEACH · PROFILE AND PERMISSIONS FOR EACH CHILD"],
  "teach-help": ["Ask for help", "TEACH · A TEACHER OR THE ACADEMY TEAM"],
  "teach-shared": ["Shared by families", "LEARNING PLANS AND REPORTS FROM PARENTS"],
  "teach-help-admin": ["Family help requests", "QUESTIONS FROM HOME-SCHOOLING PARENTS"],
  "teach-my-checks": ["Starting checks", "SHORT QUIZZES FROM YOUR PARENT"],
};

const state = { data: null, error: null, tab: "profile", quiz: null };
let loadToken = 0;

export async function renderTeachPage(route, { quiet = false } = {}) {
  if (planRoutes.has(route)) return renderPlanPage(route, { quiet });
  if (recordRoutes.has(route)) return renderRecordsPage(route, { quiet });
  const [title, subtitle] = titles[route];
  const needed = { "teach-shared": ["teacher", "tutor"], "teach-help-admin": ["admin", "system"], "teach-my-checks": ["student"] }[route] || ["parent"];
  if (!needed.includes(role())) {
    teachShell(title, subtitle, messageCard("Not available", route === "teach-my-checks" ? "Starting checks are for learners." : needed.includes("parent") ? "Sign in with a parent account to teach your children at home." : "This screen isn't available for your account."));
    return;
  }
  const token = ++loadToken;
  if (!quiet) {
    state.data = null;
    state.error = null;
    state.quiz = null;
    teachShell(title, subtitle, loading());
  }
  try {
    state.data = await loaders[route]();
    state.error = null;
  } catch (error) {
    state.error = error;
  }
  if (token !== loadToken || currentRoute() !== route) return;
  draw(route);
}

function draw(route = currentRoute()) {
  const [title, subtitle] = titles[route];
  if (state.error) return teachShell(title, subtitle, errorCard(state.error));
  teachShell(title, subtitle, views[route](state.data));
}

// Re-renders the open Teach screen after a change (not while a form is open).
export function refreshTeach({ force = false } = {}) {
  const route = currentRoute();
  if (!teachRoutes.has(route)) return;
  if (!force && document.querySelector("[data-th-modal-host] .cl-modal")) return;
  void renderTeachPage(route, { quiet: true });
}

export function handleTeachRealtime(message) {
  if (message.type === "teach-updated" || message.type === "schoolwork-updated" || message.type === "lesson-plans-updated") {
    if (message.type === "teach-updated") forgetLearners();
    refreshTeach();
  }
}

window.addEventListener("teach-refresh", () => refreshTeach({ force: true }));

const loaders = {
  "teach-today": () => api("/api/teach/today"),
  "teach-setup": async () => {
    const learners = await loadLearners({ fresh: true });
    const learner = chosenLearner(learners);
    return { learners, setup: learner ? await api(`/api/teach/learners/${learner.id}/setup`) : null };
  },
  "teach-help": () => api("/api/teach/help"),
  "teach-shared": () => api("/api/teach/shared"),
  "teach-help-admin": () => api("/api/teach/help-admin"),
  "teach-my-checks": () => api("/api/teach/my-checks"),
};

/* ================= Today ================= */

const setupSteps = [
  ["profile", "Profile", "teach-setup"],
  ["permissions", "Permissions", "teach-setup"],
  ["check", "Starting check", "teach-checks"],
  ["plan", "Learning plan", "teach-plan"],
];

function setupChecklist(learner) {
  const done = setupSteps.filter(([key]) => learner.setup[key]).length;
  if (done === setupSteps.length) return "";
  return `<div class="th-setup"><span class="th-setup-head">${icon("clipboard-check")}Setup · ${done} of ${setupSteps.length} done</span>
    <ol>${setupSteps.map(([key, label, route]) => `<li class="${learner.setup[key] ? "is-done" : ""}"><a href="#${route}" data-th-pick="${learner.id}">${learner.setup[key] ? icon("check") : icon("circle-dot")}${label}</a></li>`).join("")}</ol></div>`;
}

function weekBars(rows) {
  if (!rows.length) return '<p class="cl-muted">No teaching time logged this week yet.</p>';
  const max = Math.max(...rows.map((row) => row.minutes));
  return `<ul class="th-bars">${rows.map((row) => `<li><span>${escapeHtml(row.subject)}</span><span class="th-bar"><i style="width:${Math.max(4, Math.round((row.minutes / max) * 100))}%"></i></span><strong>${minutesText(row.minutes)}</strong></li>`).join("")}</ul>`;
}

function todayLesson(learner, lesson) {
  const loggedBadge = lesson.logged
    ? lesson.logged.status === "skipped" ? epBadge("Skipped", "orange") : epBadge(`Done · ${minutesText(lesson.logged.minutes)}`, "green", "check")
    : lesson.status === "taught" ? epBadge("Taught", "green", "check") : lesson.status === "missed" ? epBadge("Needs rescheduling", "orange") : epBadge("Planned", "blue", "clock");
  const actions = lesson.mine && !lesson.logged && lesson.status !== "taught"
    ? `<button class="ep-button ep-button-secondary" type="button" data-th-open-lesson="${lesson.id}">${icon("play-circle")}Start</button>
       <button class="ep-button ep-button-primary" type="button" data-th-done="${lesson.id}" data-learner="${learner.id}">${icon("check")}Done</button>`
    : `<button class="ep-button ep-button-secondary" type="button" data-th-open-lesson="${lesson.id}">${icon("eye")}Open</button>`;
  return `<li class="th-today-lesson"><time>${formatTime(lesson.scheduledAt)}</time>
    <span class="th-grow"><strong>${escapeHtml(lesson.title)}</strong><small>${escapeHtml([lesson.subjectName, `${lesson.minutes} min`, lesson.mine ? "" : `with ${lesson.author}`].filter(Boolean).join(" · "))}</small></span>
    ${loggedBadge}<span class="cl-actions">${actions}</span></li>`;
}

function todayCard(learner) {
  return `<section class="ep-card th-child-card">
    <header class="cl-row"><span class="th-avatar">${escapeHtml(learner.name.slice(0, 1).toUpperCase())}</span>
      <div class="cl-grow"><h3>${escapeHtml(learner.name)}</h3><p class="cl-muted">${escapeHtml(learner.grade || "Class not set")}</p></div>
      <div class="cl-actions">
        <button class="ep-button ep-button-secondary" type="button" data-th-quick-lesson="${learner.id}">${icon("plus")}Add lesson</button>
        <button class="ep-button ep-button-secondary" type="button" data-th-log="${learner.id}">${icon("clock")}Log activity</button>
        <a class="ep-button ep-button-secondary" href="#teach-work" data-th-assign="${learner.id}">${icon("send")}Assign work</a>
      </div></header>
    ${setupChecklist(learner)}
    <div class="th-today-grid">
      <div><h4 class="th-subhead">${icon("calendar")}Today's lessons</h4>
        ${learner.lessons.length ? `<ul class="th-list">${learner.lessons.map((lesson) => todayLesson(learner, lesson)).join("")}</ul>` : `<p class="cl-muted">No lessons planned for today. <button class="th-link" type="button" data-th-quick-lesson="${learner.id}">Add one</button> or open the <a href="#teach-timetable" data-th-pick="${learner.id}">timetable</a>.</p>`}
        ${learner.activities.length ? `<h4 class="th-subhead">${icon("clock")}Also done today</h4><ul class="th-list">${learner.activities.map((item) => `<li><span class="th-grow"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.subjectName)}</small></span>${item.status === "skipped" ? epBadge("Skipped", "orange") : epBadge(minutesText(item.minutes), "green")}</li>`).join("")}</ul>` : ""}
      </div>
      <div><h4 class="th-subhead">${icon("clipboard-check")}Work to check</h4>
        ${learner.toCheck.length ? `<ul class="th-list">${learner.toCheck.map((item) => `<li><span class="th-grow"><strong>${escapeHtml(item.title)}</strong><small>Handed in ${escapeHtml(formatWhen(item.submittedAt))}</small></span><a class="ep-button ep-button-primary" href="#teach-work" data-th-check-work="${item.id}" data-learner="${learner.id}">Check</a></li>`).join("")}</ul>` : '<p class="cl-muted">Nothing waiting.</p>'}
        <h4 class="th-subhead">${icon("chart")}This week</h4>${weekBars(learner.weekMinutes)}
      </div>
    </div>
  </section>`;
}

const views = {};

views["teach-today"] = (data) => {
  const date = formatDay(data.day, { weekday: "long", day: "numeric", month: "long" });
  if (!data.learners.length) {
    return `${hero("house", date, "Your home school at a glance: lessons, work to check and time spent.")}${noTaughtChildren(data.otherChildren)}`;
  }
  const lessons = data.learners.reduce((sum, learner) => sum + learner.lessons.length, 0);
  const toCheck = data.learners.reduce((sum, learner) => sum + learner.toCheck.length, 0);
  const minutes = data.learners.reduce((sum, learner) => sum + learner.weekMinutes.reduce((total, row) => total + row.minutes, 0), 0);
  return `${hero("house", date, "Your home school at a glance: lessons, work to check and time spent.", `<a class="ep-button ep-button-primary" href="#teach-timetable">${icon("calendar")}Open timetable</a>`)}
    <div class="ep-grid lh-stats">
      ${epStat({ value: String(lessons), label: "Lessons today", iconName: "calendar", tone: "blue" })}
      ${epStat({ value: String(toCheck), label: "Work to check", iconName: "clipboard-check", tone: toCheck ? "orange" : "green" })}
      ${epStat({ value: minutesText(minutes), label: "Taught this week", iconName: "clock", tone: "teal" })}
      ${epStat({ value: String(data.learners.length), label: data.learners.length === 1 ? "Child taught at home" : "Children taught at home", iconName: "users", tone: "purple" })}
    </div>
    ${data.learners.map(todayCard).join("")}
    ${data.otherChildren.length ? `<p class="cl-muted th-note">${icon("info")}Not taught at home: ${escapeHtml(data.otherChildren.map((child) => child.name).join(", "))}. Turn it on in <a href="#teach-setup">Home-school setup</a>.</p>` : ""}`;
};

/* ================= Home-school setup ================= */

const grades = ["Playgroup", "Nursery", "KG", ...Array.from({ length: 12 }, (_, index) => `Class ${index + 1}`)];
const dayNames = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const styles = [["", "Not sure yet"], ["visual", "Pictures and diagrams"], ["listening", "Listening and talking"], ["reading_writing", "Reading and writing"], ["hands_on", "Hands-on activities"], ["mixed", "A mix"]];
const supports = [["extra_time", "Extra time"], ["shorter_tasks", "Shorter tasks"], ["read_aloud", "Questions read aloud"], ["frequent_breaks", "Frequent breaks"], ["large_print", "Large print"], ["quiet_space", "Quiet space"]];
const permissionInfo = [
  ["aiTutor", "AI tutor", "sparkles", "Your child can ask the AI tutor and AI assistant questions. When off, these are hidden and blocked."],
  ["teacherMessaging", "Messages with teachers", "message", "Your child can message teachers you connected. When off, neither side can send messages; you can still read their chats."],
  ["liveRecording", "Live-class recordings", "video", "Teachers can ask to record live classes your child is in. When off, recordings can't start while your child is in the class."],
  ["leaderboard", "Leaderboard", "award", "Your child's chosen name and photo can appear on the XP leaderboard for signed-in users."],
];

function chip(name, value, label, checked) {
  return `<label class="cl-chip-check"><input type="checkbox" name="${name}" value="${escapeHtml(value)}" ${checked ? "checked" : ""}><span>${escapeHtml(label)}</span></label>`;
}

function subjectRows(learner, profile, teachers) {
  const subjects = [...new Set([...learner.subjects, ...profile.subjectLevels.map((row) => row.subject), ...profile.subjectTeachers.map((row) => row.subject)])];
  if (!subjects.length) {
    return `<p class="cl-muted">${escapeHtml(learner.name)} has no subjects yet. Choose the class and subjects in <a href="#family-setup">Child access</a>, or add a subject here.</p>`;
  }
  return subjects.map((subject) => subjectRow(subject, profile, teachers)).join("");
}

function subjectRow(subject, profile, teachers) {
  const level = profile.subjectLevels.find((row) => row.subject === subject)?.level || "";
  const who = profile.subjectTeachers.find((row) => row.subject === subject) || { who: "parent", name: "", teacherId: null };
  return `<div class="th-subject-row" data-th-subject-row>
    <input type="hidden" name="rowSubject" value="${escapeHtml(subject)}">
    <strong class="th-subject-name">${escapeHtml(subject)}</strong>
    <label class="ep-field"><span>Working at</span><select name="rowLevel"><option value="">Same as their class</option>${grades.map((grade) => `<option ${grade === level ? "selected" : ""}>${grade}</option>`).join("")}</select></label>
    <label class="ep-field"><span>Who teaches it</span><select name="rowWho" data-th-who>
      <option value="parent" ${who.who === "parent" ? "selected" : ""}>Me (parent)</option>
      <option value="family" ${who.who === "family" ? "selected" : ""}>Another family member</option>
      ${teachers.length ? `<option value="teacher" ${who.who === "teacher" ? "selected" : ""}>A connected teacher</option>` : ""}
    </select></label>
    <label class="ep-field" ${who.who === "family" ? "" : "hidden"} data-th-who-family><span>Family member</span><input name="rowName" maxlength="80" value="${escapeHtml(who.name || "")}" placeholder="For example: Grandmother"></label>
    <label class="ep-field" ${who.who === "teacher" ? "" : "hidden"} data-th-who-teacher><span>Teacher</span><select name="rowTeacher">${teachers.map((teacher) => `<option value="${teacher.id}" ${teacher.id === who.teacherId ? "selected" : ""}>${escapeHtml(teacher.name)}</option>`).join("")}</select></label>
  </div>`;
}

function profileForm(setup) {
  const { learner, profile, teachers } = setup;
  return `<form class="ep-card th-form" data-th-form="profile" data-learner="${learner.id}">
    <label class="cl-switch th-big-switch"><input type="checkbox" name="teachingOn" ${profile.teachingOn ? "checked" : ""}><span></span><b>I teach ${escapeHtml(learner.name)} at home</b></label>
    <p class="cl-muted">When this is on, ${escapeHtml(learner.name)} appears in Today, the learning plan, timetable, work, portfolio, starting checks and reports.</p>
    <fieldset class="th-fieldset"><legend>School days and hours</legend>
      <div class="cl-form-fields">
        <label class="ep-field"><span>Home-school start date</span><input type="date" name="startDate" value="${escapeHtml(profile.startDate || "")}"></label>
        <label class="ep-field cl-number"><span>Hours a day</span><input type="number" name="hoursPerDay" min="0.5" max="12" step="0.5" value="${profile.hoursPerDay ?? ""}"></label>
      </div>
      <div class="th-chips" role="group" aria-label="School days">${dayNames.map(([value, label]) => chip("schoolDays", value, label, profile.schoolDays.includes(value))).join("")}</div>
    </fieldset>
    <fieldset class="th-fieldset"><legend>Subjects: level and who teaches</legend>
      <div data-th-subjects>${subjectRows(learner, profile, teachers)}</div>
      <div class="cl-row"><input class="th-inline-input" data-th-new-subject maxlength="120" placeholder="Another subject, for example Quran or Art" aria-label="New subject"><button class="ep-button ep-button-secondary" type="button" data-th-add-subject>${icon("plus")}Add subject</button></div>
    </fieldset>
    <fieldset class="th-fieldset"><legend>How ${escapeHtml(learner.name)} learns</legend>
      <label class="ep-field"><span>Learns best with</span><select name="learningStyle">${styles.map(([value, label]) => `<option value="${value}" ${value === profile.learningStyle ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label class="ep-field"><span>Learning needs (optional)</span><textarea name="needs" rows="3" maxlength="1500" placeholder="Anything that helps: special needs, attention, reading, health…">${escapeHtml(profile.needs)}</textarea></label>
      <div class="th-chips" role="group" aria-label="Support">${supports.map(([value, label]) => chip("accommodations", value, label, profile.accommodations.includes(value))).join("")}</div>
      <label class="ep-field"><span>Other support (optional)</span><input name="otherSupport" maxlength="200" value="${escapeHtml(profile.otherSupport)}"></label>
    </fieldset>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Save profile</button>
      ${profile.updatedAt ? `<span class="cl-muted">Last saved ${escapeHtml(formatWhen(profile.updatedAt))}</span>` : ""}</div>
  </form>`;
}

function permissionsPanel(setup) {
  const { learner, permissions } = setup;
  return `<section class="ep-card th-form">
    <p class="cl-muted">These settings change what ${escapeHtml(learner.name)} can do in EduPilot. ${escapeHtml(learner.name)} is told when you change one.</p>
    <ul class="th-permissions">${permissionInfo.map(([key, label, iconName, text]) => `<li>
      <span class="th-permission-icon">${icon(iconName)}</span>
      <span class="th-grow"><strong>${label}</strong><small>${text}</small>
        ${key === "leaderboard" && !permissions.values.leaderboard ? `<input class="th-inline-input" data-th-board-name maxlength="40" placeholder="Name to show, for example ${escapeHtml(learner.name.split(" ")[0])}" value="${escapeHtml(permissions.leaderboardName || learner.name.split(" ")[0])}" aria-label="Leaderboard name">` : ""}
        ${key === "leaderboard" && permissions.values.leaderboard && permissions.leaderboardName ? `<small>Shown as "${escapeHtml(permissions.leaderboardName)}"</small>` : ""}</span>
      <label class="cl-switch"><input type="checkbox" data-th-permission="${key}" data-learner="${learner.id}" ${permissions.values[key] ? "checked" : ""}><span></span><b>${permissions.values[key] ? "Allowed" : "Off"}</b></label>
    </li>`).join("")}</ul>
    <h4 class="th-subhead">${icon("clock")}History</h4>
    ${permissions.history.length ? `<ul class="th-list th-history">${permissions.history.map((event) => `<li><span class="th-grow"><strong>${escapeHtml(event.label)}: ${event.allowed ? "allowed" : "turned off"}</strong><small>${escapeHtml(formatWhen(event.at))}${event.by ? ` · by ${escapeHtml(event.by)}` : ""}</small></span>${epBadge(event.allowed ? "Allowed" : "Off", event.allowed ? "green" : "slate")}</li>`).join("")}</ul>` : '<p class="cl-muted">No changes yet. Everything is allowed until you turn something off.</p>'}
  </section>`;
}

views["teach-setup"] = (data) => {
  if (!data.learners.length) return `${hero("settings", "Home-school setup", "Set up each child you teach at home.")}${noTaughtChildren([])}`;
  const { setup } = data;
  const chosen = data.learners.find((learner) => learner.id === setup.learner.id);
  return `${hero("settings", "Home-school setup", "A home-school profile and permissions for each child.")}
    <div class="ep-card lh-bar">
      <div class="lh-tabs">${[["profile", "Profile", "user-round"], ["permissions", "Permissions", "shield"]].map(([key, label, iconName]) => `<button class="lh-tab ${state.tab === key ? "is-active" : ""}" type="button" data-th-tab="${key}" ${state.tab === key ? 'aria-current="page"' : ""}>${icon(iconName)}${label}</button>`).join("")}</div>
      ${learnerPicker(data.learners, chosen)}
    </div>
    ${state.tab === "permissions" ? permissionsPanel(setup) : profileForm(setup)}`;
};

function profileBody(form) {
  const rows = [...form.querySelectorAll("[data-th-subject-row]")].map((row) => ({
    subject: row.querySelector("[name=rowSubject]").value,
    level: row.querySelector("[name=rowLevel]").value,
    who: row.querySelector("[name=rowWho]").value,
    name: row.querySelector("[name=rowName]").value,
    teacherId: row.querySelector("[name=rowTeacher]")?.value || null,
  }));
  const data = new FormData(form);
  return {
    teachingOn: form.teachingOn.checked,
    startDate: form.startDate.value,
    hoursPerDay: form.hoursPerDay.value,
    schoolDays: data.getAll("schoolDays"),
    subjectLevels: rows.filter((row) => row.level).map(({ subject, level }) => ({ subject, level })),
    subjectTeachers: rows.map(({ subject, who, name, teacherId }) => ({ subject, who, name, teacherId })),
    learningStyle: form.learningStyle.value,
    needs: form.needs.value,
    accommodations: data.getAll("accommodations"),
    otherSupport: form.otherSupport.value,
  };
}

/* ================= Ask for help ================= */

const helpTopics = [["plan_review", "Review my learning plan"], ["subject_help", "Help with a subject"], ["assessment", "Checking my child's level"], ["resources", "Books and materials"], ["other", "Something else"]];
const helpStatus = { sent: ["Sent", "blue", "send"], replied: ["Replied", "green", "message"], closed: ["Closed", "slate", "check"] };

function helpCard(request, { admin = false } = {}) {
  const [label, tone, iconName] = helpStatus[request.status];
  const who = request.target === "teacher" ? `To ${request.teacher?.name || "a teacher"} in Messages` : "To the academy team";
  return `<article class="ep-card th-help-card">
    <header class="cl-row"><div class="cl-grow"><strong>${escapeHtml(request.topicLabel)}</strong>
      <small class="cl-muted">${escapeHtml([admin ? `From ${request.guardian.name}` : who, request.learner ? `about ${request.learner.name}` : "", formatWhen(request.createdAt)].filter(Boolean).join(" · "))}</small></div>
      ${epBadge(label, tone, iconName)}</header>
    <p class="th-pre">${escapeHtml(request.details)}</p>
    ${request.planId || request.reportId ? `<p class="cl-muted">${icon("file")}${[request.planId ? "Learning plan shared" : "", request.reportId ? "Report shared" : ""].filter(Boolean).join(" · ")}</p>` : ""}
    ${request.target === "admin" ? `${request.replies.length ? `<ul class="th-replies">${request.replies.map((reply) => `<li class="${reply.author.role === "parent" ? "is-family" : ""}"><strong>${escapeHtml(reply.author.name)}</strong><small>${escapeHtml(formatWhen(reply.at))}</small><p class="th-pre">${escapeHtml(reply.body)}</p></li>`).join("")}</ul>` : ""}
      ${request.status !== "closed" ? `<form class="th-reply" data-th-form="help-reply" data-id="${request.id}"><textarea name="body" rows="2" maxlength="2000" required placeholder="${admin ? "Reply to the parent" : "Add more details"}" aria-label="Reply"></textarea><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send</button></form>` : ""}` : ""}
    <div class="cl-actions">
      ${request.target === "teacher" && request.conversationId ? `<button class="ep-button ep-button-secondary" type="button" data-th-open-chat="${request.conversationId}">${icon("message")}Open chat</button>` : ""}
      ${request.status !== "closed" && (admin || request.target === "admin" || request.status === "replied" || request.status === "sent") ? `<button class="ep-button ep-button-ghost" type="button" data-th-help-close="${request.id}">${icon("check")}Close request</button>` : ""}
    </div>
  </article>`;
}

function helpForm(data) {
  const learners = data.learners;
  return modalFrame("Ask for help", "TEACH · HELP", `<form class="cl-form" data-th-form="help">
    <div class="cl-form-fields">
      <label class="ep-field"><span>About</span><select name="learnerId" data-th-help-learner><option value="">The whole family</option>${learners.map((learner) => `<option value="${learner.id}">${escapeHtml(learner.name)}</option>`).join("")}</select></label>
      <label class="ep-field"><span>I need help with</span><select name="topic">${helpTopics.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
    </div>
    <label class="ep-field"><span>What do you need?</span><textarea name="details" rows="4" maxlength="2000" required minlength="10" placeholder="For example: My son finds fractions hard. How should I teach them at home?"></textarea></label>
    <div class="cl-form-fields">
      <label class="ep-field"><span>Send to</span><select name="target" data-th-help-target><option value="admin">The academy team</option></select></label>
      <label class="ep-field" data-th-help-plan hidden><span>Share a learning plan (optional)</span><select name="planId"><option value="">No</option></select></label>
      <label class="ep-field" data-th-help-report hidden><span>Share a report (optional)</span><select name="reportPeriod"><option value="">No</option><option value="week">This week</option><option value="term">This term</option><option value="year">Last 12 months</option></select></label>
    </div>
    <p class="cl-muted" data-th-help-note>Choose a child to send it to one of their connected teachers instead.</p>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send</button></div>
  </form>`);
}

function syncHelpForm(form) {
  const learnerId = Number(form.learnerId.value);
  const teachers = (state.data?.teachers || []).filter((teacher) => teacher.learnerId === learnerId);
  const target = form.target.value;
  form.target.innerHTML = `<option value="admin">The academy team</option>${teachers.map((teacher) => `<option value="teacher:${teacher.id}" ${target === `teacher:${teacher.id}` ? "selected" : ""}>${escapeHtml(teacher.name)} (teacher)</option>`).join("")}`;
  const toTeacher = form.target.value.startsWith("teacher:");
  const plans = (state.data?.plans || []).filter((plan) => plan.learnerId === learnerId);
  form.planId.innerHTML = `<option value="">No</option>${plans.map((plan) => `<option value="${plan.id}">${escapeHtml(plan.title)}</option>`).join("")}`;
  form.querySelector("[data-th-help-plan]").hidden = !learnerId || !plans.length;
  form.querySelector("[data-th-help-report]").hidden = !toTeacher;
  form.querySelector("[data-th-help-note]").textContent = !learnerId
    ? "Choose a child to send it to one of their connected teachers instead."
    : teachers.length ? "A teacher gets it in Messages. The academy team answers here." : "This child has no connected teachers yet, so it goes to the academy team.";
}

views["teach-help"] = (data) => {
  const open = data.requests.filter((request) => request.status !== "closed");
  const closed = data.requests.filter((request) => request.status === "closed");
  return `${hero("help", "Ask for help", "Ask a connected teacher (in Messages) or the academy team. You can share your learning plan or a report so they have the full picture.",
    `<button class="ep-button ep-button-primary" type="button" data-th-help-new>${icon("plus")}Ask for help</button>`)}
    ${data.requests.length ? `${open.length ? `<h3 class="th-section-title">Open</h3>${open.map((request) => helpCard(request)).join("")}` : ""}
      ${closed.length ? `<h3 class="th-section-title">Closed</h3>${closed.map((request) => helpCard(request)).join("")}` : ""}`
    : epEmptyState({ title: "No help requests yet", text: "When you ask a teacher or the academy team for help, the request and its replies appear here." })}`;
};

views["teach-help-admin"] = (data) => {
  const open = data.requests.filter((request) => request.status !== "closed");
  return `${hero("help", "Family help requests", role() === "system" ? "Questions from home-schooling parents in every academy that were sent to the academy team." : "Questions from home-schooling parents in your academy.")}
    ${data.requests.length ? `<p class="cl-muted">${open.length} open · ${data.requests.length - open.length} closed</p>${data.requests.map((request) => helpCard(request, { admin: true })).join("")}`
    : epEmptyState({ title: "No requests", text: "When a parent asks the academy team for help from Teach → Ask for help, it appears here." })}`;
};

/* ================= Shared by families (teacher) ================= */

registerDownload("shared-plan", ({ id }) => {
  const plan = state.data.plans.find((item) => String(item.id) === id);
  return learningPlanDocument(plan, plan.learner?.name || "Learner");
});
registerDownload("shared-report", ({ id }) => reportDocument(state.data.reports.find((item) => String(item.id) === id).report));

function sharedPlan(plan) {
  const achieved = plan.goals.filter((goal) => goal.status === "achieved").length;
  const subjects = [...new Set(plan.goals.map((goal) => goal.subjectName))];
  return `<article class="ep-card th-shared-plan">
    <header class="cl-row"><div class="cl-grow"><p class="cl-eyebrow">${escapeHtml(plan.learner?.name || "Learner")}</p><h3>${escapeHtml(plan.title)}</h3>
      <small class="cl-muted">${escapeHtml(formatDay(plan.startDate))} – ${escapeHtml(formatDay(plan.endDate))} · ${achieved} of ${plan.goals.length} goals achieved</small></div>
      ${epBadge(plan.status === "active" ? "Active" : "Archived", plan.status === "active" ? "green" : "slate")}
      ${plan.goals.length ? downloadButton("shared-plan", { id: plan.id, small: true }) : ""}</header>
    ${subjects.length ? subjects.map((subject) => `<h4 class="th-subhead">${escapeHtml(subject)}</h4><ul class="th-list">${plan.goals.filter((goal) => goal.subjectName === subject).map((goal) => `<li><span class="th-grow"><strong>${escapeHtml(goal.title)}</strong><small>${goal.targetDate ? `By ${escapeHtml(formatDay(goal.targetDate))}` : "No target date"}${goal.notes ? ` · ${escapeHtml(goal.notes)}` : ""}</small></span>${goalBadge(goal.status)}</li>`).join("")}</ul>`).join("") : '<p class="cl-muted">No goals yet.</p>'}
    ${commentsBlock(plan)}
  </article>`;
}

export function commentsBlock(plan) {
  return `<div class="th-comments"><h4 class="th-subhead">${icon("message")}Comments</h4>
    ${plan.comments.length ? `<ul class="th-replies">${plan.comments.map((comment) => `<li class="${comment.author.role === "parent" ? "is-family" : ""}"><strong>${escapeHtml(comment.author.name)}</strong><small>${escapeHtml(formatWhen(comment.at))}</small><p class="th-pre">${escapeHtml(comment.body)}</p></li>`).join("")}</ul>` : '<p class="cl-muted">No comments yet.</p>'}
    <form class="th-reply" data-th-form="plan-comment" data-id="${plan.id}"><textarea name="body" rows="2" maxlength="1500" required placeholder="${role() === "parent" ? "Reply to the teacher" : "Suggest changes or encourage the family"}" aria-label="Comment"></textarea><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send</button></form></div>`;
}

views["teach-shared"] = (data) => `${hero("users", "Shared by families", "Learning plans and reports that parents of your learners shared with you. Comment on a plan to help the family.")}
  <div class="ep-card lh-bar"><div class="lh-tabs">${[["plans", `Plans (${data.plans.length})`, "target"], ["reports", `Reports (${data.reports.length})`, "chart"]].map(([key, label, iconName]) => `<button class="lh-tab ${(state.tab === "reports" ? "reports" : "plans") === key ? "is-active" : ""}" type="button" data-th-tab="${key}">${icon(iconName)}${label}</button>`).join("")}</div></div>
  ${state.tab === "reports"
    ? data.reports.length ? data.reports.map((item) => `<section class="ep-card th-shared-report"><div class="cl-row"><p class="cl-eyebrow cl-grow">Shared by ${escapeHtml(item.sharedBy)} · ${escapeHtml(formatWhen(item.at))}</p>${downloadButton("shared-report", { id: item.id, small: true })}</div>${renderReportBody(item.report)}</section>`).join("")
      : epEmptyState({ title: "No reports shared yet", text: "When a parent shares a weekly, term or yearly report with you, it appears here." })
    : data.plans.length ? data.plans.map(sharedPlan).join("")
      : epEmptyState({ title: "No plans shared yet", text: "When a parent shares their child's learning plan with you, it appears here so you can comment." })}`;

/* ================= Starting checks (child) ================= */

function quizView(check) {
  return `<section class="ep-card th-quiz"><p class="cl-eyebrow">${escapeHtml(check.subjectName)} · ${check.questions.length} questions</p>
    <h3>Starting check</h3><p class="cl-muted">This isn't a test with marks for your report. It helps your parent see where to start. Do your best and skip what you don't know.</p>
    <form class="cl-form" data-th-form="quiz" data-id="${check.id}">
      ${check.questions.map((question, index) => `<fieldset class="th-question"><legend><b>${index + 1}.</b> ${escapeHtml(question.prompt)}</legend>
        ${question.type === "choice"
          ? question.options.map((option, optionIndex) => `<label class="th-option"><input type="radio" name="q-${question.id}" value="${optionIndex}"><span>${escapeHtml(option)}</span></label>`).join("")
          : `<input class="th-inline-input" name="q-${question.id}" maxlength="160" aria-label="Your answer">`}
        ${question.hint ? `<details class="th-hint"><summary>Hint</summary><p>${escapeHtml(question.hint)}</p></details>` : ""}
      </fieldset>`).join("")}
      <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Finish</button><button class="ep-button ep-button-ghost" type="button" data-th-quiz-cancel>Not now</button></div>
    </form></section>`;
}

views["teach-my-checks"] = (data) => {
  if (state.quiz) {
    const check = data.checks.find((item) => item.id === state.quiz);
    if (check?.status === "waiting") return quizView(check);
  }
  const waiting = data.checks.filter((check) => check.status === "waiting");
  const done = data.checks.filter((check) => check.status === "done");
  return `${hero("clipboard-check", "Starting checks", "Short quizzes from your parent. They show where to start, so lessons fit you.")}
    ${waiting.length ? `<h3 class="th-section-title">Waiting for you</h3><ul class="th-list th-cards">${waiting.map((check) => `<li class="ep-card"><span class="th-grow"><strong>${escapeHtml(check.subjectName)}</strong><small>${check.questionCount} questions · sent ${escapeHtml(formatWhen(check.createdAt))}</small></span><button class="ep-button ep-button-primary" type="button" data-th-quiz-start="${check.id}">${icon("play-circle")}Start</button></li>`).join("")}</ul>` : ""}
    ${done.length ? `<h3 class="th-section-title">Done</h3><ul class="th-list th-cards">${done.map((check) => `<li class="ep-card"><span class="th-grow"><strong>${escapeHtml(check.subjectName)}</strong><small>${check.score} of ${check.total} · ${escapeHtml(formatDay(check.checkedOn))}</small></span>${levelBadge(check.level)}</li>`).join("")}</ul>` : ""}
    ${data.checks.length ? "" : epEmptyState({ title: "Nothing to do", text: "When your parent sends you a starting check, it appears here." })}`;
};

/* ================= events ================= */

document.addEventListener("click", async (event) => {
  const route = currentRoute();
  const target = event.target.closest("button, a");
  if (!target || !teachRoutes.has(route)) return;
  const data = target.dataset;

  if ("thClose" in data) return closeModal();
  if ("thRetry" in data) return refreshTeach({ force: true });
  if (data.thPick) chooseLearner(data.thPick);
  if (data.thAssign) {
    chooseLearner(data.thAssign);
    sessionStorage.setItem("edupilotTeachAssign", "1");
  }
  if (data.thCheckWork) {
    chooseLearner(data.learner);
    sessionStorage.setItem("edupilotTeachCheck", data.thCheckWork);
  }
  if (data.thOpenLesson) {
    sessionStorage.setItem("edupilotPlanId", data.thOpenLesson);
    window.location.hash = "lesson-plan";
    return;
  }
  if (data.thOpenChat) {
    sessionStorage.setItem("edupilotActiveChat", data.thOpenChat);
    window.location.hash = "messages";
    return;
  }
  if (!ownRoutes.has(route)) return;

  if (data.thDone) {
    const learner = state.data.learners.find((item) => item.id === Number(data.learner));
    const lesson = learner?.lessons.find((item) => item.id === data.thDone);
    if (lesson) lessonDoneModal({ learnerId: learner.id, lesson: { id: lesson.id, title: lesson.title, minutes: lesson.minutes, subjectName: lesson.subjectName, at: lesson.scheduledAt, status: lesson.status } });
    return;
  }
  if (data.thLog) {
    const learner = state.data.learners.find((item) => item.id === Number(data.thLog));
    return logActivityModal({ learner });
  }
  if (data.thQuickLesson) {
    const learner = state.data.learners.find((item) => item.id === Number(data.thQuickLesson));
    return quickLessonModal({ learner, day: todayKey() });
  }
  if (data.thTab) {
    state.tab = data.thTab;
    return draw();
  }
  if ("thAddSubject" in data) {
    const input = document.querySelector("[data-th-new-subject]");
    const subject = input?.value.trim();
    if (!subject) return input?.focus();
    const host = document.querySelector("[data-th-subjects]");
    if ([...host.querySelectorAll("[name=rowSubject]")].some((item) => item.value.toLowerCase() === subject.toLowerCase())) return toast("That subject is already listed.");
    if (!host.querySelector("[data-th-subject-row]")) host.innerHTML = "";
    host.insertAdjacentHTML("beforeend", subjectRow(subject, { subjectLevels: [], subjectTeachers: [] }, state.data.setup.teachers));
    input.value = "";
    return;
  }
  if ("thHelpNew" in data) {
    setModal(helpForm(state.data));
    syncHelpForm(document.querySelector("[data-th-form=help]"));
    return;
  }
  if (data.thHelpClose) {
    if (!window.confirm("Close this help request?")) return;
    await busy(target, async () => {
      try {
        toast((await api(`/api/teach/help/${data.thHelpClose}/close`, { method: "POST" })).message);
        refreshTeach({ force: true });
      } catch (error) {
        toast(error.message);
      }
    });
    return;
  }
  if (data.thQuizStart) {
    state.quiz = data.thQuizStart;
    return draw();
  }
  if ("thQuizCancel" in data) {
    state.quiz = null;
    return draw();
  }
});

document.addEventListener("change", async (event) => {
  const route = currentRoute();
  if (!teachRoutes.has(route)) return;
  const target = event.target;
  if (target.matches("[data-th-learner]")) {
    chooseLearner(target.value);
    return refreshTeach({ force: true });
  }
  if (!ownRoutes.has(route)) return;
  if (target.matches("[data-th-who]")) {
    const row = target.closest("[data-th-subject-row]");
    row.querySelector("[data-th-who-family]").hidden = target.value !== "family";
    row.querySelector("[data-th-who-teacher]").hidden = target.value !== "teacher";
    return;
  }
  if (target.matches("[data-th-help-learner], [data-th-help-target]")) return syncHelpForm(target.form);
  if (target.matches("[data-th-permission]")) {
    const key = target.dataset.thPermission;
    const allowed = target.checked;
    const body = { key, allowed };
    if (key === "leaderboard" && allowed) body.displayName = document.querySelector("[data-th-board-name]")?.value || "";
    target.disabled = true;
    try {
      const result = await api(`/api/teach/learners/${target.dataset.learner}/permissions`, { method: "PUT", body: JSON.stringify(body) });
      state.data.setup.permissions = result.permissions;
      toast(result.message);
      draw();
    } catch (error) {
      target.checked = !allowed;
      target.disabled = false;
      toast(error.message);
    }
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-th-form]");
  if (!form) return;
  const kind = form.dataset.thForm;
  if (!["profile", "help", "help-reply", "plan-comment", "quiz"].includes(kind)) return;
  event.preventDefault();
  const button = form.querySelector("[type=submit]");
  await busy(button, async () => {
    try {
      if (kind === "profile") {
        const result = await api(`/api/teach/learners/${form.dataset.learner}/profile`, { method: "PUT", body: JSON.stringify(profileBody(form)) });
        forgetLearners();
        toast(result.message);
        refreshTeach({ force: true });
      } else if (kind === "help") {
        const body = formObject(form);
        const [target, teacherId] = String(body.target).split(":");
        const request = { topic: body.topic, details: body.details, learnerId: body.learnerId || null, target, teacherId: teacherId || null, planId: body.planId || null, reportPeriod: target === "teacher" ? body.reportPeriod || "" : "" };
        if (target === "teacher") {
          const topic = helpTopics.find(([value]) => value === body.topic)?.[1] || "Help";
          const learner = state.data.learners.find((item) => item.id === Number(body.learnerId));
          const extras = [body.planId ? "I've shared the learning plan with you (Teach → Shared by families)." : "", body.reportPeriod ? "I've shared a report with you too." : ""].filter(Boolean).join(" ");
          setStatus("Sending the message…");
          await api(`/api/teachers/${teacherId}/messages`, { method: "POST", body: JSON.stringify({ body: `Help request about ${learner?.name || "my child"} · ${topic}\n\n${body.details}${extras ? `\n\n${extras}` : ""}`.slice(0, 2000) }) });
        }
        const result = await api("/api/teach/help", { method: "POST", body: JSON.stringify(request) });
        closeModal();
        toast(result.message);
        refreshTeach({ force: true });
      } else if (kind === "help-reply") {
        const result = await api(`/api/teach/help/${form.dataset.id}/replies`, { method: "POST", body: JSON.stringify({ body: form.body.value }) });
        toast(result.message);
        refreshTeach({ force: true });
      } else if (kind === "plan-comment") {
        const result = await api(`/api/teach/plans/${form.dataset.id}/comments`, { method: "POST", body: JSON.stringify({ body: form.body.value }) });
        toast(result.message);
        refreshTeach({ force: true });
      } else if (kind === "quiz") {
        const check = state.data.checks.find((item) => item.id === form.dataset.id);
        const answers = {};
        for (const question of check.questions) {
          const value = new FormData(form).get(`q-${question.id}`);
          if (value !== null && value !== "") answers[question.id] = question.type === "choice" ? Number(value) : String(value);
        }
        const result = await api(`/api/teach/my-checks/${check.id}`, { method: "POST", body: JSON.stringify({ answers }) });
        state.quiz = null;
        toast(`${result.message} You got ${result.score} of ${result.total}.`);
        refreshTeach({ force: true });
      }
    } catch (error) {
      if (form.closest(".cl-modal")) setStatus(error.message);
      else toast(error.message);
    }
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && teachRoutes.has(currentRoute()) && document.querySelector("[data-th-modal-host] .cl-modal")) closeModal();
});
