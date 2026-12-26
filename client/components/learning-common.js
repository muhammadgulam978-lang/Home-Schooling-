// Shared helpers for the chapter pages, lesson plans, the learner's week and
// progress screens (curriculum Phases 3–6).
import { icon, escapeHtml } from "../utils.js";
import { currentApiUser } from "../session.js";
import { epBadge } from "./ui-kit.js";

export function api(path, options) {
  return window.edupilotApi.request(path, options);
}

export function toast(message) {
  window.appShared.showDemoToast(message);
}

export function currentRoute() {
  return window.location.hash.slice(1);
}

export const role = () => currentApiUser()?.role || "";
export const isFamilyRole = () => ["parent", "teacher", "tutor"].includes(role());
export const isEducator = () => ["teacher", "tutor"].includes(role());

/* ---------- which learner the page is about ---------- */

let learnerCache = null;

// Children (parent) or connected learners (teacher/tutor), from the lesson-plan options.
export async function loadLearners({ fresh = false } = {}) {
  if (!isFamilyRole()) return [];
  if (!learnerCache || fresh) learnerCache = (await api("/api/lesson-plans/options")).learners;
  return learnerCache;
}

export function chosenLearnerId(learners) {
  if (role() === "student") return currentApiUser()?.id || null;
  const saved = Number(sessionStorage.getItem("edupilotLearnerId"));
  if (learners.some((learner) => learner.id === saved)) return saved;
  return learners[0]?.id || null;
}

export function chooseLearner(id) {
  sessionStorage.setItem("edupilotLearnerId", String(id));
}

export function learnerQuery(learnerId) {
  return role() === "student" || !learnerId ? "" : `learnerId=${encodeURIComponent(learnerId)}`;
}

export function learnerSwitch(learners, learnerId) {
  if (role() === "student" || learners.length < 2) return "";
  return `<label class="lh-learner"><span>${icon("users")}Learner</span>
    <select data-lh-learner>${learners.map((learner) => `<option value="${learner.id}" ${learner.id === learnerId ? "selected" : ""}>${escapeHtml(learner.name)}${learner.grade ? ` · ${escapeHtml(learner.grade)}` : ""}</option>`).join("")}</select></label>`;
}

/* ---------- labels ---------- */

export const chapterStatusInfo = {
  not_started: ["Not started", "slate", "circle-dot"],
  in_progress: ["In progress", "blue", "play-circle"],
  taught: ["Taught", "teal", "presentation"],
  practised: ["Practised", "purple", "target"],
  mastered: ["Mastered", "green", "award"],
};
export const chapterStatusOrder = ["not_started", "in_progress", "taught", "practised", "mastered"];

export function chapterBadge(status) {
  const [label, tone, iconName] = chapterStatusInfo[status] || chapterStatusInfo.not_started;
  return epBadge(label, tone, iconName);
}

export const objectiveInfo = { met: ["Met", "green"], partly: ["Partly", "orange"], not_yet: ["Not yet", "red"] };
export function objectiveBadge(status) {
  if (!status) return epBadge("Not checked", "slate");
  const [label, tone] = objectiveInfo[status];
  return epBadge(label, tone);
}

export const lessonTypeLabels = { live: "Live class", self_study: "Self-study", home_activity: "Home activity", revision: "Revision", test: "Test" };
export const planStatusInfo = {
  draft: ["Draft", "slate", "file-pen-line"],
  scheduled: ["Scheduled", "blue", "calendar"],
  taught: ["Taught", "green", "circle-check"],
  missed: ["Needs rescheduling", "orange", "triangle-alert"],
  cancelled: ["Cancelled", "red", "circle-x"],
};
export function planBadge(status) {
  const [label, tone, iconName] = planStatusInfo[status] || planStatusInfo.draft;
  return epBadge(label, tone, iconName);
}

/* ---------- dates ---------- */

const pad = (value) => String(value).padStart(2, "0");
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function weekStart(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

export function parseDay(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function formatWhen(iso, { withDay = true } = {}) {
  if (!iso) return "Not scheduled";
  const date = new Date(iso);
  return date.toLocaleString("en-GB", withDay
    ? { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }
    : { hour: "2-digit", minute: "2-digit" });
}

export function formatDay(date, options = { weekday: "short", day: "numeric", month: "short" }) {
  return date.toLocaleDateString("en-GB", options);
}

// For <input type="datetime-local">.
export function localInputValue(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/* ---------- moving between pages ---------- */

export function openChapter(chapterId, subjectId) {
  sessionStorage.setItem("edupilotLearnChapter", chapterId);
  if (subjectId) sessionStorage.setItem("edupilotLearnSubject", subjectId);
  window.location.hash = "learn-chapter";
}

export function openSubject(subjectId) {
  sessionStorage.setItem("edupilotLearnSubject", subjectId);
  window.location.hash = "learn-subject";
}

export function openPlan(planId) {
  sessionStorage.setItem("edupilotPlanId", planId);
  sessionStorage.setItem("edupilotPlanFrom", currentRoute());
  window.location.hash = "lesson-plan";
}

// prefill: { chapterId, subjectId, learnerIds, ... } for a new plan; or { id } to edit one.
export function openPlanEditor(prefill = {}) {
  sessionStorage.setItem("edupilotPlanEdit", JSON.stringify(prefill));
  window.location.hash = "lesson-plan-edit";
}

export function errorCard(title, error) {
  return `<section class="ep-card ep-message"><h2>${escapeHtml(title)}</h2><p role="alert">${escapeHtml(error.message || String(error))}</p></section>`;
}

export function onlyFor(roles, text) {
  return roles.includes(role()) ? "" : `<section class="ep-card ep-message"><h2>Not available</h2><p>${escapeHtml(text)}</p></section>`;
}
