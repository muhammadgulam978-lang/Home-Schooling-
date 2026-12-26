// Teach → Learning plan (teach-plan) and Weekly timetable (teach-timetable),
// plus the lesson modals Today uses too (Add lesson, Done / Skip, Log activity).
// Teachers use the same plan screen as "Learner plans" (teach-learner-plans): each subject is
// planned by whoever teaches it (Home-school setup), and both sides can comment.
// Lessons are lesson plans (/api/lesson-plans); time spent goes into the teaching log.
import { icon, escapeHtml } from "../utils.js";
import { currentApiUser } from "../session.js";
import { epBadge, epEmptyState, epProgress } from "../components/ui-kit.js";
import {
  api, toast, currentRoute, role, teachShell, hero, messageCard, errorCard, loading, modalFrame, setModal, closeModal, setStatus,
  loadLearners, chosenLearner, learnerPicker, taughtLearners, noTaughtChildren, goalBadge, goalStatusInfo,
  dayKey, todayKey, parseDay, addDays, mondayOf, formatDay, formatTime, formatWhen, minutesText, localInputValue,
  formObject, busy, subjectField,
} from "../components/teach-common.js";
import { registerDownload, downloadButton, block, chart } from "../components/document-download.js";

export const planRoutes = new Set(["teach-plan", "teach-timetable", "teach-learner-plans"]);

const state = { learners: [], learner: null, plans: null, teachers: [], subjects: [], access: "parent", week: null, log: [], goals: [], weekStart: null, error: null };
let loadToken = 0;
let suggestion = [];
let modalGoals = [];
const refresh = () => window.dispatchEvent(new Event("teach-refresh"));

export async function renderPlanPage(route, { quiet = false } = {}) {
  const forTeacher = route === "teach-learner-plans";
  const title = forTeacher ? "Learner plans" : route === "teach-plan" ? "Learning plan" : "Weekly timetable";
  const subtitle = forTeacher ? "TEACHER · PLAN THE SUBJECTS FAMILIES GAVE YOU" : route === "teach-plan" ? "TEACH · GOALS FOR THE TERM, SUBJECT BY SUBJECT" : "TEACH · WHAT TO TEACH EACH DAY";
  if (forTeacher ? !["teacher", "tutor"].includes(role()) : role() !== "parent") {
    return teachShell(title, subtitle, messageCard("Not available", forTeacher ? "Learner plans are for teachers and tutors." : "Sign in with a parent account to teach your children at home."));
  }
  const token = ++loadToken;
  if (!quiet) teachShell(title, subtitle, loading());
  try {
    state.learners = forTeacher ? (await api("/api/teach/plan-learners")).learners : taughtLearners(await loadLearners());
    state.learner = chosenLearner(state.learners);
    state.error = null;
    if (state.learner) {
      if (route !== "teach-timetable") {
        const data = await api(`/api/teach/plans?learnerId=${state.learner.id}`);
        state.plans = data.plans;
        state.teachers = data.teachers;
        state.subjects = data.subjects || [];
        state.access = data.access || "parent";
      } else {
        await loadWeek();
      }
    }
  } catch (error) {
    state.error = error;
  }
  if (token !== loadToken || currentRoute() !== route) return;
  if (state.error) return teachShell(title, subtitle, errorCard(state.error));
  if (!state.learner) {
    return teachShell(title, subtitle, forTeacher
      ? messageCard("No learner plans yet", "When a parent picks you to teach one of their child's subjects (in their Home-school setup), or shares a plan with you, the child appears here. You then plan your subjects and the parent plans the rest.")
      : noTaughtChildren(await loadLearners()));
  }
  teachShell(title, subtitle, route === "teach-timetable" ? timetableView() : planView());
}

/* ================= Download ================= */

// Goals by status, and how many are achieved in each subject.
export function goalCharts(goals) {
  const subjects = [...new Set(goals.map((goal) => goal.subjectName))];
  const statusOf = (goal) => (goalStatusInfo[goal.status] ? goal.status : "not_started");
  return block.charts(
    chart.donut("Goals by status", [["achieved", "good"], ["in_progress", "info"], ["not_started", "neutral"]].map(([status, tone]) => [goalStatusInfo[status][0], goals.filter((goal) => statusOf(goal) === status).length, tone])),
    chart.stacked("Goals by subject", [["Achieved", "good"], ["In progress", "info"], ["Not started", "neutral"]], subjects.map((subject) => {
      const own = goals.filter((goal) => goal.subjectName === subject);
      return [subject, ["achieved", "in_progress", "not_started"].map((status) => own.filter((goal) => statusOf(goal) === status).length)];
    })));
}

// Used for the parent's plan, the teacher's Learner plans and "Shared by families".
export function learningPlanDocument(plan, learnerName, ownerOf = () => "") {
  const achieved = plan.goals.filter((goal) => goal.status === "achieved").length;
  const subjects = [...new Set(plan.goals.map((goal) => goal.subjectName))];
  return {
    title: plan.title,
    subtitle: `Learning plan · ${learnerName}`,
    fileName: `Learning plan - ${learnerName} - ${plan.title}`,
    meta: [
      ["Learner", learnerName],
      ["Dates", `${formatDay(plan.startDate)} – ${formatDay(plan.endDate)}`],
      ["Made by", plan.createdBy || ""],
      ["Taught by", subjects.map((subject) => [subject, ownerOf(subject)]).filter(([, owner]) => owner).map(([subject, owner]) => `${subject}: ${owner}`).join("\n")],
    ],
    blocks: [
      block.stats([["Goals achieved", `${achieved} of ${plan.goals.length}`], ["Subjects", subjects.length]]),
      goalCharts(plan.goals),
      ...block.section("Goals", block.table(["Subject", "Goal", "Target date", "Chapter", "Status", "Notes"], subjects.flatMap((subject) => plan.goals
        .filter((goal) => goal.subjectName === subject)
        .map((goal) => [subject, goal.title, goal.targetDate ? formatDay(goal.targetDate) : "", goal.chapter ? String(goal.chapter.number) : "", (goalStatusInfo[goal.status] || goalStatusInfo.not_started)[0], goal.notes || ""])), { primary: true })),
    ],
  };
}

registerDownload("learning-plan", () => learningPlanDocument(chosenPlan(), state.learner.name, (subject) => {
  const owner = state.subjects.find((item) => item.name.toLowerCase() === subject.toLowerCase())?.owner;
  return owner ? owner.name || (owner.who === "parent" ? "Parent" : "") : "";
}));

registerDownload("teach-timetable", () => {
  const end = dayKey(addDays(parseDay(state.weekStart), 6));
  const items = weekItems().filter((item) => itemDay(item)).sort((a, b) => itemDay(a).localeCompare(itemDay(b)) || String(a.at || "").localeCompare(String(b.at || "")));
  if (!items.length) throw new Error("Nothing is planned this week.");
  const range = `${formatDay(state.weekStart, { day: "numeric", month: "short" })} – ${formatDay(end)}`;
  return {
    title: `Weekly timetable · ${state.learner.name}`,
    subtitle: range,
    fileName: `Timetable - ${state.learner.name} - ${state.weekStart}`,
    blocks: [{ type: "week", days: Array.from({ length: 7 }, (_, index) => {
      const day = dayKey(addDays(parseDay(state.weekStart), index));
      return { label: formatDay(day, { weekday: "short", day: "numeric" }), items: items.filter((item) => itemDay(item) === day).map((item) => {
        const [status = "", tone] = itemStatus(item) || [];
        return { title: item.title, time: item.at ? formatTime(item.at) : "", type: (kindInfo[item.kind] || kindInfo.lesson)[0], status, tone: { green: "good", orange: "warn" }[tone] || "info" };
      }) };
    }) }, block.table(["Day", "Time", "Type", "What", "Details", "Status"], items.map((item) => [
      formatDay(itemDay(item), { weekday: "short", day: "numeric", month: "short" }), formatTime(item.at), (kindInfo[item.kind] || kindInfo.lesson)[0],
      item.title, item.detail || "", itemStatus(item)?.[0] || ""]), { primary: true })],
  };
});

/* ================= Learning plan ================= */

function chosenPlan() {
  const plans = state.plans || [];
  const saved = sessionStorage.getItem("edupilotTeachPlan");
  return plans.find((plan) => plan.id === saved) || plans.find((plan) => plan.status === "active") || plans[0] || null;
}

const isTeacherView = () => state.access === "teacher";
const editableSubjects = () => state.subjects.filter((subject) => subject.canEdit).map((subject) => subject.name);
const me = () => currentApiUser()?.id;

function ownerLabel(owner) {
  if (!owner) return "";
  if (owner.who === "teacher") return owner.teacherId && owner.teacherId === me() ? "You teach this" : `Taught by ${owner.name}`;
  if (owner.who === "family") return `Taught by ${owner.name}`;
  return isTeacherView() ? "Taught by the parent" : "You teach this";
}

function ownerTone(owner) {
  return owner?.who === "teacher" ? "purple" : owner?.who === "family" ? "orange" : "teal";
}

function goalRow(goal) {
  const links = [
    ...goal.lessons.map((lesson) => `<button class="th-chip-link" type="button" data-th-open-lesson="${lesson.id}" title="Open lesson">${icon("presentation")}${escapeHtml(lesson.title)}</button>`),
    ...goal.work.map((item) => `<span class="th-chip-link">${icon("send")}${escapeHtml(item.title)}</span>`),
    ...goal.materials.map((material) => `<button class="th-chip-link" type="button" data-th-open-material="${material.id}" title="Open file">${icon("folder-open")}${escapeHtml(material.title)}</button>`),
  ];
  const who = goal.updatedBy || goal.createdBy;
  const main = `<div class="th-goal-main">
      <strong>${escapeHtml(goal.title)}</strong>
      <small class="cl-muted">${goal.targetDate ? `By ${escapeHtml(formatDay(goal.targetDate))}` : "No target date"}${goal.chapter ? ` · Chapter ${goal.chapter.number}` : ""}${goal.notes ? ` · ${escapeHtml(goal.notes)}` : ""}${who ? ` · ${goal.updatedBy ? "Last changed" : "Added"} by ${escapeHtml(who)}` : ""}</small>
      ${links.length ? `<div class="th-chip-row">${links.join("")}</div>` : ""}
    </div>`;
  // Subjects someone else teaches are read-only here; comments are how to suggest changes.
  if (!goal.canEdit) return `<li class="th-goal is-readonly">${main}${goalBadge(goal.status)}</li>`;
  return `<li class="th-goal">
    ${main}
    <label class="th-status-select"><span class="sr-only">Status</span><select data-th-goal-status="${goal.id}">${Object.entries(goalStatusInfo).map(([value, [label]]) => `<option value="${value}" ${value === goal.status ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <details class="th-menu"><summary class="ep-icon-button" aria-label="More for this goal">${icon("more")}</summary><div class="th-menu-list">
      ${isTeacherView() ? "" : `<button type="button" data-th-goal-lesson="${goal.id}">${icon("calendar")}Add to timetable</button>
      <button type="button" data-th-goal-work="${goal.id}">${icon("send")}Set work</button>`}
      <button type="button" data-th-goal-link="${goal.id}" data-kind="lesson">${icon("presentation")}Link a lesson plan</button>
      <button type="button" data-th-goal-link="${goal.id}" data-kind="material">${icon("folder-open")}Link a file</button>
      <button type="button" data-th-goal-edit="${goal.id}">${icon("pencil")}Edit goal</button>
      <button type="button" data-th-goal-delete="${goal.id}">${icon("trash")}Remove goal</button>
    </div></details>
  </li>`;
}

function ownersStrip() {
  if (!state.subjects.length) return "";
  return `<div class="th-owners" aria-label="Who plans each subject">${state.subjects.map((subject) => `<span class="th-owner ep-tone-${ownerTone(subject.owner)}">${escapeHtml(subject.name)}<small>${escapeHtml(ownerLabel(subject.owner))}</small></span>`).join("")}</div>`;
}

function planView() {
  const learner = state.learner;
  const plans = state.plans || [];
  const plan = chosenPlan();
  const teacherView = isTeacherView();
  const mySubjects = learner.mySubjects || [];
  const canMake = !teacherView || mySubjects.length > 0;
  const intro = teacherView
    ? `Plans for ${learner.name}. ${mySubjects.length ? `You plan ${mySubjects.join(", ")}; ` : ""}the parent plans the subjects taught at home. Comment to work together.`
    : `Goals for ${learner.name}'s term, subject by subject. You plan the subjects you teach; a teacher you chose in Home-school setup plans theirs.`;
  const top = `${hero("target", teacherView ? "Learner plans" : "Learning plan", intro,
    canMake ? `<button class="ep-button ep-button-primary" type="button" data-th-plan-new>${icon("plus")}New plan</button>` : "")}
    <div class="ep-card lh-bar">
      ${plans.length > 1 ? `<label class="lh-learner"><span>${icon("target")}Plan</span><select data-th-plan-pick>${plans.map((item) => `<option value="${item.id}" ${item.id === plan?.id ? "selected" : ""}>${escapeHtml(item.title)}${item.status === "archived" ? " (archived)" : ""}</option>`).join("")}</select></label>` : `<span class="cl-muted">${plans.length ? "" : "No plan yet"}</span>`}
      ${learnerPicker(state.learners, learner, teacherView ? { label: "Learner" } : {})}
    </div>`;
  if (!plan) {
    return `${top}${epEmptyState({
      title: "No learning plan yet",
      text: teacherView
        ? `${learner.name} has no plan yet. Make one for the term, then add goals for ${mySubjects.join(", ") || "your subjects"}. The parent sees it and adds their own subjects.`
        : `Make a plan for ${learner.name}'s term: choose the dates, then add goals yourself or let EduPilot spread the chapters across the weeks.`,
      action: canMake ? `<button class="ep-button ep-button-primary" type="button" data-th-plan-new>${icon("plus")}Make a plan</button>` : "",
    })}`;
  }
  const can = plan.can || {};
  const achieved = plan.goals.filter((goal) => goal.status === "achieved").length;
  const subjects = [...new Set(plan.goals.map((goal) => goal.subjectName))];
  const menu = [
    can.edit ? `<button type="button" data-th-plan-edit>${icon("pencil")}Edit name and dates</button>` : "",
    can.archive ? `<button type="button" data-th-plan-archive>${icon("folder-open")}${plan.status === "archived" ? "Make active again" : "Archive"}</button>` : "",
    can.remove ? `<button type="button" data-th-plan-delete>${icon("trash")}Delete plan</button>` : "",
  ].filter(Boolean).join("");
  const talk = teacherView || plan.sharedWith.length || plan.teachers?.length || plan.comments.length;
  return `${top}
    <section class="ep-card th-plan-head">
      <div class="cl-row"><div class="cl-grow"><p class="cl-eyebrow">${escapeHtml(formatDay(plan.startDate))} – ${escapeHtml(formatDay(plan.endDate))}${plan.createdBy ? ` · Made by ${escapeHtml(plan.createdBy)}` : ""}</p><h3>${escapeHtml(plan.title)}</h3>
        ${plan.sharedWith.length ? `<small class="cl-muted">${icon("users")}Shared with ${escapeHtml(plan.sharedWith.map((teacher) => teacher.name).join(", "))}</small>` : ""}</div>
        ${plan.status === "archived" ? epBadge("Archived", "slate") : ""}
        <div class="cl-actions">
          ${can.addGoal ? `<button class="ep-button ep-button-primary" type="button" data-th-goal-new>${icon("plus")}Add goal</button>` : ""}
          ${can.suggest ? `<button class="ep-button ep-button-secondary" type="button" data-th-suggest>${icon("sparkles")}Suggest weekly pace</button>` : ""}
          ${plan.goals.length ? downloadButton("learning-plan") : ""}
          ${can.share ? `<button class="ep-button ep-button-secondary" type="button" data-th-plan-share>${icon("users")}Share with a teacher</button>` : ""}
          ${menu ? `<details class="th-menu"><summary class="ep-icon-button" aria-label="More for this plan">${icon("more")}</summary><div class="th-menu-list">${menu}</div></details>` : ""}
        </div></div>
      ${plan.goals.length ? epProgress(achieved, plan.goals.length, `${achieved} of ${plan.goals.length} goals achieved`) : ""}
      ${ownersStrip()}
    </section>
    ${subjects.length ? subjects.map((subject) => {
      const goals = plan.goals.filter((goal) => goal.subjectName === subject);
      const done = goals.filter((goal) => goal.status === "achieved").length;
      const owner = state.subjects.find((item) => item.name.toLowerCase() === subject.toLowerCase())?.owner || goals[0].owner;
      return `<section class="ep-card th-subject"><header class="cl-row"><h3 class="cl-grow">${escapeHtml(subject)}</h3>${epBadge(ownerLabel(owner), ownerTone(owner))}${epBadge(`${done} of ${goals.length}`, done === goals.length ? "green" : "blue")}</header>
        <ul class="th-goals">${goals.map(goalRow).join("")}</ul></section>`;
    }).join("") : epEmptyState({
      title: "No goals yet",
      text: can.addGoal ? "Add goals for the subjects you teach, or use \"Suggest weekly pace\" to spread the chapters across the term." : "Goals appear here once they're added.",
      action: can.addGoal ? `<button class="ep-button ep-button-primary" type="button" data-th-goal-new>${icon("plus")}Add goal</button>` : "",
    })}
    ${talk ? `<section class="ep-card">${commentsMarkup(plan)}</section>` : ""}`;
}

function commentsMarkup(plan) {
  return `<div class="th-comments"><h4 class="th-subhead">${icon("message")}${isTeacherView() ? "Comments with the family" : "Comments with teachers"}</h4>
    ${plan.comments.length ? `<ul class="th-replies">${plan.comments.map((comment) => `<li class="${comment.author.role === "parent" ? "is-family" : ""}"><strong>${escapeHtml(comment.author.name)}</strong><small>${escapeHtml(formatWhen(comment.at))}</small><p class="th-pre">${escapeHtml(comment.body)}</p></li>`).join("")}</ul>` : '<p class="cl-muted">No comments yet.</p>'}
    <form class="th-reply" data-th-form="plan-comment" data-id="${plan.id}"><textarea name="body" rows="2" maxlength="1500" required placeholder="${isTeacherView() ? "Write to the family" : "Write to the teacher"}" aria-label="Comment"></textarea><button class="ep-button ep-button-primary" type="submit">${icon("send")}Send</button></form></div>`;
}

function planForm(plan = null) {
  const start = plan?.startDate || todayKey();
  const end = plan?.endDate || dayKey(addDays(parseDay(start), 90));
  return modalFrame(plan ? "Edit plan" : "New learning plan", `TEACH · ${state.learner.name.toUpperCase()}`, `<form class="cl-form" data-th-form="${plan ? "plan-edit" : "plan-new"}">
    <label class="ep-field"><span>Name</span><input name="title" maxlength="120" required value="${escapeHtml(plan?.title || "")}" placeholder="For example: Term 1 2026–27"></label>
    <div class="cl-form-fields"><label class="ep-field"><span>Term starts</span><input type="date" name="startDate" required value="${start}"></label>
      <label class="ep-field"><span>Term ends</span><input type="date" name="endDate" required value="${end}"></label></div>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}${plan ? "Save" : "Make plan"}</button></div>
  </form>`);
}

function goalForm(goal = null) {
  const plan = chosenPlan();
  return modalFrame(goal ? "Edit goal" : "Add a goal", `TEACH · ${plan.title.toUpperCase()}`, `<form class="cl-form" data-th-form="goal" data-id="${goal?.id || ""}">
    ${subjectField({ ...state.learner, subjects: editableSubjects() }, goal?.subjectName || "")}
    ${isTeacherView() ? `<p class="cl-muted">You can add goals for ${escapeHtml(editableSubjects().join(", ") || "the subjects you teach")}.</p>` : ""}
    <label class="ep-field"><span>Goal</span><input name="title" maxlength="200" required value="${escapeHtml(goal?.title || "")}" placeholder="For example: Add and subtract fractions"></label>
    <div class="cl-form-fields"><label class="ep-field"><span>Target date (optional)</span><input type="date" name="targetDate" min="${plan.startDate}" max="${plan.endDate}" value="${goal?.targetDate || ""}"></label>
      <label class="ep-field"><span>Status</span><select name="status">${Object.entries(goalStatusInfo).map(([value, [label]]) => `<option value="${value}" ${value === (goal?.status || "not_started") ? "selected" : ""}>${label}</option>`).join("")}</select></label></div>
    <label class="ep-field"><span>Notes (optional)</span><textarea name="notes" rows="2" maxlength="1500">${escapeHtml(goal?.notes || "")}</textarea></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}${goal ? "Save goal" : "Add goal"}</button></div>
  </form>`);
}

function shareForm(plan) {
  if (!state.teachers.length) {
    return modalFrame("Share with a teacher", "TEACH · LEARNING PLAN", `<p>${escapeHtml(state.learner.name)} has no connected teachers yet. Connect a teacher in <a href="#find-teachers">Find teachers</a>, then share the plan so they can comment.</p>`);
  }
  const shared = new Set(plan.sharedWith.map((teacher) => teacher.id));
  return modalFrame("Share with a teacher", "TEACH · LEARNING PLAN", `<form class="cl-form" data-th-form="plan-share">
    <p class="cl-muted">Teachers you share with can read the plan and its goals and leave comments. They can't change it.</p>
    <div class="th-checks">${state.teachers.map((teacher) => `<label class="th-check"><input type="checkbox" name="teacher" value="${teacher.id}" ${shared.has(teacher.id) ? "checked" : ""}><span>${escapeHtml(teacher.name)}</span></label>`).join("")}</div>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Save sharing</button></div>
  </form>`);
}

async function suggestModal(plan) {
  setModal(modalFrame("Suggested weekly pace", `TEACH · ${plan.title.toUpperCase()}`, loading("Working out the weeks…"), { wide: true }));
  try {
    const data = await api(`/api/teach/plans/${plan.id}/suggest`);
    const body = data.goals.length
      ? `<form class="cl-form" data-th-form="goal-suggest">
          <p class="cl-muted">${data.weeks} weeks. Untick anything you don't want, then add the rest as goals. You can change every goal afterwards.</p>
          ${data.notes.length ? `<ul class="th-notes">${data.notes.map((note) => `<li>${icon("info")}${escapeHtml(note)}</li>`).join("")}</ul>` : ""}
          <div class="th-suggest-list">${data.goals.map((goal, index) => `<label class="th-check th-suggest"><input type="checkbox" name="pick" value="${index}" checked>
            <span><b>Week ${goal.week}</b> · ${escapeHtml(goal.subjectName)}<br>${escapeHtml(goal.title)}<small> · by ${escapeHtml(formatDay(goal.targetDate))}</small></span></label>`).join("")}</div>
          <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("plus")}Add selected goals</button></div>
        </form>`
      : `<p>${escapeHtml(data.emptyReason)}</p>`;
    suggestion = data.goals;
    setModal(modalFrame("Suggested weekly pace", `TEACH · ${plan.title.toUpperCase()}`, body, { wide: true }));
  } catch (error) {
    setModal(modalFrame("Suggested weekly pace", "TEACH", `<p role="alert">${escapeHtml(error.message)}</p>`));
  }
}

async function linkModal(goal, kind) {
  setModal(modalFrame(kind === "lesson" ? "Link a lesson plan" : "Link a file", `TEACH · ${goal.title.toUpperCase()}`, loading()));
  try {
    let options = [];
    if (kind === "lesson") {
      const { plans } = await api("/api/lesson-plans?view=mine");
      options = (plans || []).filter((plan) => (plan.learners || []).some((learner) => learner.id === state.learner.id) && !goal.lessons.some((item) => item.id === plan.id))
        .map((plan) => ({ id: plan.id, label: plan.title, detail: plan.scheduledAt ? formatWhen(plan.scheduledAt) : "Not scheduled" }));
    } else {
      const { materials } = await api("/api/materials?view=mine");
      options = (materials || []).filter((material) => !goal.materials.some((item) => item.id === material.id))
        .map((material) => ({ id: material.id, label: material.title, detail: material.subject || "" }));
    }
    const body = options.length
      ? `<form class="cl-form" data-th-form="goal-link" data-goal="${goal.id}" data-kind="${kind}">
          <div class="th-suggest-list">${options.map((option, index) => `<label class="th-check"><input type="radio" name="refId" value="${option.id}" ${index === 0 ? "checked" : ""}><span>${escapeHtml(option.label)}${option.detail ? `<small> · ${escapeHtml(option.detail)}</small>` : ""}</span></label>`).join("")}</div>
          <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Link</button></div></form>`
      : `<p>${kind === "lesson" ? `You have no other lesson plans for ${escapeHtml(state.learner.name)}. Use "Add to timetable" or make one in <a href="#lesson-plans">Lesson plans</a>.` : 'You have no other files. Add one in <a href="#materials">My materials</a>.'}</p>`;
    setModal(modalFrame(kind === "lesson" ? "Link a lesson plan" : "Link a file", `TEACH · ${goal.title.toUpperCase()}`, body));
  } catch (error) {
    setModal(modalFrame("Link", "TEACH", `<p role="alert">${escapeHtml(error.message)}</p>`));
  }
}

const findGoal = (id) => chosenPlan()?.goals.find((goal) => goal.id === id) || null;

/* ================= Weekly timetable ================= */

async function loadWeek() {
  if (!state.weekStart) state.weekStart = dayKey(mondayOf());
  const end = dayKey(addDays(parseDay(state.weekStart), 6));
  const [week, log, plans] = await Promise.all([
    api(`/api/learning/week?learnerId=${state.learner.id}&start=${state.weekStart}`),
    api(`/api/teach/log?learnerId=${state.learner.id}&start=${state.weekStart}&end=${end}`),
    api(`/api/teach/plans?learnerId=${state.learner.id}`),
  ]);
  state.week = week.items;
  state.log = log.entries;
  state.goals = plans.plans.filter((plan) => plan.status === "active").flatMap((plan) => plan.goals.map((goal) => ({ ...goal, planTitle: plan.title })));
}

const itemDay = (item) => (item.at ? dayKey(new Date(item.at)) : item.day);
const kindInfo = {
  lesson: ["Lesson", "blue", "presentation"],
  homework: ["Work due", "orange", "clipboard-check"],
  live: ["Live class", "purple", "video"],
  study: ["Study plan", "teal", "book-open"],
  self: ["Self-study", "teal", "book-open"],
  log: ["Activity", "green", "clock"],
};

// The week's items: planned ones, activities, and lessons that were skipped (a cancelled lesson leaves the week).
function weekItems() {
  return [
    ...(state.week || []),
    ...state.log.filter((entry) => !entry.planId || !findLesson(entry.planId)).map((entry) => ({ kind: "log", id: entry.id, title: entry.title, day: entry.day, minutes: entry.minutes, status: entry.status, detail: entry.subjectName })),
  ];
}

// [label, tone, icon] shown on the card and in the download, or null when there is nothing to say yet.
function itemStatus(item) {
  const logged = item.kind === "lesson" ? state.log.find((entry) => entry.planId === item.id) : null;
  if (logged) return logged.status === "skipped" ? ["Skipped", "orange"] : [`Done · ${minutesText(logged.minutes)}`, "green", "check"];
  if (item.kind === "lesson") return item.status === "taught" ? ["Taught", "green", "check"] : item.status === "missed" ? ["Needs rescheduling", "orange"] : null;
  if (item.kind === "homework") {
    const label = item.status === "graded" ? "Checked" : item.status === "submitted" ? "Handed in" : item.status === "needs_revision" ? "Try again" : "Not handed in";
    return [label, item.status === "graded" ? "green" : "orange"];
  }
  if (item.kind === "log") return item.status === "skipped" ? ["Skipped", "orange"] : [minutesText(item.minutes), "green"];
  return null;
}

function weekItem(item) {
  const [label, tone, iconName] = kindInfo[item.kind] || kindInfo.lesson;
  const mine = item.kind === "lesson" && item.plan?.author?.id === currentApiUser()?.id;
  const logged = item.kind === "lesson" ? state.log.find((entry) => entry.planId === item.id) : null;
  const movable = mine && ["scheduled", "missed"].includes(item.status) && !logged;
  const shownStatus = itemStatus(item);
  const status = shownStatus ? epBadge(...shownStatus) : "";
  return `<article class="lw-item th-week-item ep-tone-${tone} ${movable ? "is-movable" : ""} ${item.status === "missed" && !logged ? "is-missed" : ""}" ${movable ? `draggable="true" data-th-drag="${item.id}"` : ""}>
    <span class="lw-item-top">${icon(iconName)}${label}${item.at ? `<time>${formatTime(item.at)}</time>` : ""}</span>
    <strong>${escapeHtml(item.title)}</strong>
    ${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}
    ${status}
    ${mine && !logged && item.status !== "taught" ? `<span class="th-item-actions">
      <button type="button" data-th-done-week="${item.id}" title="Mark done">${icon("check")}<span>Done</span></button>
      <button type="button" data-th-skip="${item.id}" title="Skip">${icon("close")}<span>Skip</span></button>
      <button type="button" data-th-move="${item.id}" title="Move">${icon("calendar")}<span>Move</span></button></span>`
      : item.kind === "lesson" ? `<span class="th-item-actions"><button type="button" data-th-open-lesson="${item.id}">${icon("eye")}<span>Open</span></button></span>` : ""}
    ${item.kind === "log" ? `<span class="th-item-actions"><button type="button" data-th-log-delete="${item.id}" title="Remove">${icon("trash")}<span>Remove</span></button></span>` : ""}
  </article>`;
}

function timetableView() {
  const learner = state.learner;
  const start = parseDay(state.weekStart);
  const end = addDays(start, 6);
  const days = Array.from({ length: 7 }, (_, index) => dayKey(addDays(start, index)));
  const items = weekItems();
  const doneMinutes = state.log.filter((entry) => entry.status === "done").reduce((sum, entry) => sum + entry.minutes, 0);
  const weekEnd = dayKey(end);
  const dueGoals = state.goals.filter((goal) => goal.status !== "achieved" && goal.targetDate && goal.targetDate >= state.weekStart && goal.targetDate <= weekEnd
    && !goal.lessons.some((lesson) => lesson.scheduledAt && dayKey(new Date(lesson.scheduledAt)) >= state.weekStart && dayKey(new Date(lesson.scheduledAt)) <= weekEnd));
  return `${hero("calendar", "Weekly timetable", `${learner.name}'s week: lessons, work due and live classes. Drag your lessons to another day to move them, and mark each one done or skipped.`,
    `<button class="ep-button ep-button-primary" type="button" data-th-add-lesson>${icon("plus")}Add lesson</button>`)}
    <section class="ep-card lw-head">
      <div class="lw-range">
        <button class="ep-icon-button" type="button" data-th-week="-7" aria-label="Previous week">${icon("arrow")}</button>
        <h2>${escapeHtml(formatDay(state.weekStart, { day: "numeric", month: "short" }))} – ${escapeHtml(formatDay(weekEnd, { day: "numeric", month: "short", year: "numeric" }))}</h2>
        <button class="ep-icon-button lw-next" type="button" data-th-week="7" aria-label="Next week">${icon("arrow")}</button>
        <button class="ep-button ep-button-secondary" type="button" data-th-week="0">This week</button>
      </div>
      <div class="cl-actions">${learnerPicker(state.learners, learner)}
        <button class="ep-button ep-button-secondary" type="button" data-th-log-new>${icon("clock")}Log activity</button>
        ${items.length ? downloadButton("teach-timetable") : ""}</div>
    </section>
    <p class="cl-muted th-note">${icon("clock")}Logged this week: <b>${minutesText(doneMinutes)}</b> · Taught lessons count in reports too.</p>
    ${dueGoals.length ? `<section class="ep-card th-due"><h4 class="th-subhead">${icon("target")}From your plan this week</h4><ul class="th-list">${dueGoals.map((goal) => `<li><span class="th-grow"><strong>${escapeHtml(goal.title)}</strong><small>${escapeHtml(goal.subjectName)} · by ${escapeHtml(formatDay(goal.targetDate))}</small></span>${goalBadge(goal.status)}<button class="ep-button ep-button-secondary" type="button" data-th-goal-lesson="${goal.id}">${icon("plus")}Add to timetable</button></li>`).join("")}</ul></section>` : ""}
    <div class="lw-grid th-week">${days.map((day) => {
      const own = items.filter((item) => itemDay(item) === day).sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
      return `<section class="lw-day ${day === todayKey() ? "is-today" : ""}" data-th-drop="${day}">
        <header><span>${escapeHtml(formatDay(day, { weekday: "short" }))}</span><strong>${parseDay(day).getDate()}</strong></header>
        ${own.length ? own.map(weekItem).join("") : '<p class="lw-free">Free</p>'}
        <button class="th-day-add" type="button" data-th-add-lesson data-day="${day}" aria-label="Add a lesson on ${escapeHtml(formatDay(day, { weekday: "long" }))}">${icon("plus")}</button>
      </section>`;
    }).join("")}</div>`;
}

const findLesson = (id) => (state.week || []).find((item) => item.kind === "lesson" && item.id === id);

/* ================= shared lesson modals (Timetable and Today) ================= */

async function goalsFor(learnerId) {
  if (state.learner?.id === learnerId && state.goals.length) return state.goals;
  const data = await api(`/api/teach/plans?learnerId=${learnerId}`);
  return data.plans.filter((plan) => plan.status === "active").flatMap((plan) => plan.goals.map((goal) => ({ ...goal, planTitle: plan.title })));
}

function goalOptions(goals, selected = "") {
  return `<option value="">No goal</option>${goals.filter((goal) => goal.status !== "achieved" || goal.id === selected).map((goal) => `<option value="${goal.id}" ${goal.id === selected ? "selected" : ""}>${escapeHtml(goal.subjectName)} · ${escapeHtml(goal.title)}</option>`).join("")}`;
}

async function fillGoals(learnerId, selected = "") {
  const select = document.querySelector("[data-th-goal-select]");
  if (!select) return;
  try {
    const goals = await goalsFor(learnerId);
    modalGoals = goals;
    select.innerHTML = goalOptions(goals, selected);
  } catch {
    select.innerHTML = '<option value="">No goal</option>';
  }
}

export function quickLessonModal({ learner, day = todayKey(), goal = null }) {
  const time = "09:00";
  setModal(modalFrame("Add a lesson", `TEACH · ${learner.name.toUpperCase()}`, `<form class="cl-form" data-th-form="quick-lesson" data-learner="${learner.id}">
    <label class="ep-field"><span>Lesson</span><input name="title" maxlength="160" required value="${escapeHtml(goal?.title || "")}" placeholder="For example: Fractions with pizza slices"></label>
    <div class="cl-form-fields">${subjectField(learner, goal?.subjectName || "")}
      <label class="ep-field"><span>Goal (optional)</span><select name="goalId" data-th-goal-select><option value="">Loading…</option></select></label></div>
    <div class="cl-form-fields"><label class="ep-field"><span>Day</span><input type="date" name="day" required value="${day}"></label>
      <label class="ep-field"><span>Time</span><input type="time" name="time" required value="${time}"></label>
      <label class="ep-field cl-number"><span>Minutes</span><input type="number" name="minutes" min="5" max="240" required value="40"></label></div>
    <label class="ep-field"><span>Notes for you (optional)</span><textarea name="notes" rows="2" maxlength="3000" placeholder="What you'll use or do"></textarea></label>
    <p class="cl-muted">It's saved as a lesson plan, so you can add steps and homework later in Lesson plans.</p>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("plus")}Add lesson</button></div>
  </form>`));
  void fillGoals(learner.id, goal?.id || "");
}

export function lessonDoneModal({ learnerId, lesson }) {
  setModal(modalFrame("Mark lesson done", lesson.title.toUpperCase(), `<form class="cl-form" data-th-form="lesson-done" data-learner="${learnerId}" data-lesson="${lesson.id}" data-status="${lesson.status}" data-day="${lesson.at ? dayKey(new Date(lesson.at)) : todayKey()}">
    <input type="hidden" name="title" value="${escapeHtml(lesson.title)}"><input type="hidden" name="subjectName" value="${escapeHtml(lesson.subjectName || "Other")}">
    <div class="cl-form-fields"><label class="ep-field cl-number"><span>Time spent (minutes)</span><input type="number" name="minutes" min="1" max="600" required value="${lesson.minutes || 40}"></label>
      <label class="ep-field"><span>How did it go?</span><select name="result"><option value="well">Went well</option><option value="again">Needs another go</option></select></label></div>
    <label class="ep-field"><span>Note (optional)</span><textarea name="note" rows="2" maxlength="1000" placeholder="What went well, what to repeat"></textarea></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Mark done</button></div>
  </form>`));
}

export function logActivityModal({ learner, day = todayKey() }) {
  setModal(modalFrame("Log an activity", `TEACH · ${learner.name.toUpperCase()}`, `<form class="cl-form" data-th-form="log-activity" data-learner="${learner.id}">
    <label class="ep-field"><span>What did you do?</span><input name="title" maxlength="160" required placeholder="For example: Nature walk and leaf drawing"></label>
    <div class="cl-form-fields">${subjectField(learner)}
      <label class="ep-field"><span>Goal (optional)</span><select name="goalId" data-th-goal-select><option value="">Loading…</option></select></label></div>
    <div class="cl-form-fields"><label class="ep-field"><span>Day</span><input type="date" name="day" required value="${day}" max="${todayKey()}"></label>
      <label class="ep-field cl-number"><span>Minutes</span><input type="number" name="minutes" min="1" max="600" required value="30"></label></div>
    <label class="ep-field"><span>Note (optional)</span><textarea name="note" rows="2" maxlength="1000"></textarea></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Log it</button></div>
  </form>`));
  void fillGoals(learner.id);
}

function moveModal(lesson) {
  setModal(modalFrame("Move lesson", lesson.title.toUpperCase(), `<form class="cl-form" data-th-form="lesson-move" data-lesson="${lesson.id}">
    <label class="ep-field"><span>New day and time</span><input type="datetime-local" name="when" required value="${localInputValue(lesson.at)}"></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("calendar")}Move</button></div>
  </form>`));
}

async function moveLesson(id, when) {
  const result = await api(`/api/lesson-plans/${id}/schedule`, { method: "POST", body: JSON.stringify({ scheduledAt: when.toISOString() }) });
  toast(result.message);
}

/* ================= events ================= */

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button, a, summary");
  if (!target) return;
  const route = currentRoute();
  const data = target.dataset;
  if (!planRoutes.has(route)) return;
  if (data.thOpenMaterial) {
    sessionStorage.setItem("edupilotMaterialOpen", data.thOpenMaterial);
    window.location.hash = "materials";
    return;
  }
  const plan = chosenPlan();

  if ("thPlanNew" in data) return setModal(planForm());
  if ("thPlanEdit" in data && plan) return setModal(planForm(plan));
  if ("thPlanShare" in data && plan) return setModal(shareForm(plan));
  if ("thGoalNew" in data && plan) return setModal(goalForm());
  if ("thSuggest" in data && plan) return void suggestModal(plan);
  if ("thPlanArchive" in data && plan) {
    await busy(target, async () => {
      try {
        toast((await api(`/api/teach/plans/${plan.id}`, { method: "PATCH", body: JSON.stringify({ status: plan.status === "archived" ? "active" : "archived" }) })).message);
        refresh();
      } catch (error) { toast(error.message); }
    });
    return;
  }
  if ("thPlanDelete" in data && plan) {
    if (!window.confirm(`Delete "${plan.title}" and all its goals? Lessons, work and files stay.`)) return;
    try {
      toast((await api(`/api/teach/plans/${plan.id}`, { method: "DELETE" })).message);
      sessionStorage.removeItem("edupilotTeachPlan");
      refresh();
    } catch (error) { toast(error.message); }
    return;
  }
  if (data.thGoalEdit) return setModal(goalForm(findGoal(data.thGoalEdit)));
  if (data.thGoalDelete) {
    const goal = findGoal(data.thGoalDelete);
    if (!goal || !window.confirm(`Remove the goal "${goal.title}"?`)) return;
    try {
      toast((await api(`/api/teach/goals/${goal.id}`, { method: "DELETE" })).message);
      refresh();
    } catch (error) { toast(error.message); }
    return;
  }
  if (data.thGoalLink) return void linkModal(findGoal(data.thGoalLink), data.kind);
  if (data.thGoalLesson) {
    const goal = findGoal(data.thGoalLesson) || state.goals.find((item) => item.id === data.thGoalLesson);
    return quickLessonModal({ learner: state.learner, goal });
  }
  if (data.thGoalWork) {
    sessionStorage.setItem("edupilotTeachAssign", "1");
    sessionStorage.setItem("edupilotTeachAssignGoal", data.thGoalWork);
    window.location.hash = "teach-work";
    return;
  }

  // Timetable
  if (data.thWeek !== undefined) {
    const step = Number(data.thWeek);
    state.weekStart = step === 0 ? dayKey(mondayOf()) : dayKey(addDays(parseDay(state.weekStart), step));
    return refresh();
  }
  if ("thAddLesson" in data) return quickLessonModal({ learner: state.learner, day: data.day || todayKey() });
  if ("thLogNew" in data) return logActivityModal({ learner: state.learner });
  if (data.thDoneWeek) {
    const lesson = findLesson(data.thDoneWeek);
    if (lesson) lessonDoneModal({ learnerId: state.learner.id, lesson: { id: lesson.id, title: lesson.title, minutes: lesson.minutes, subjectName: lesson.plan?.chapter?.subject?.name || lesson.plan?.subjectName || "", at: lesson.at, status: lesson.status } });
    return;
  }
  if (data.thMove) {
    const lesson = findLesson(data.thMove);
    if (lesson) moveModal(lesson);
    return;
  }
  if (data.thSkip) {
    const lesson = findLesson(data.thSkip);
    if (!lesson || !window.confirm(`Skip "${lesson.title}"? It's cancelled and noted as skipped.`)) return;
    await busy(target, async () => {
      try {
        await api(`/api/lesson-plans/${lesson.id}/cancel`, { method: "POST" });
        await api("/api/teach/log", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, day: itemDay(lesson), subjectName: lesson.plan?.chapter?.subject?.name || lesson.plan?.subjectName || "Other", title: lesson.title, status: "skipped", planId: lesson.id }) });
        toast("Lesson skipped.");
        refresh();
      } catch (error) { toast(error.message); }
    });
    return;
  }
  if (data.thLogDelete) {
    if (!window.confirm("Remove this activity from the log?")) return;
    try {
      toast((await api(`/api/teach/log/${data.thLogDelete}`, { method: "DELETE" })).message);
      refresh();
    } catch (error) { toast(error.message); }
  }
});

document.addEventListener("change", async (event) => {
  const target = event.target;
  if (!planRoutes.has(currentRoute())) return;
  if (target.matches("[data-th-plan-pick]")) {
    sessionStorage.setItem("edupilotTeachPlan", target.value);
    return refresh();
  }
  if (target.matches("[data-th-goal-status]")) {
    target.disabled = true;
    try {
      toast((await api(`/api/teach/goals/${target.dataset.thGoalStatus}`, { method: "PATCH", body: JSON.stringify({ status: target.value }) })).message);
      refresh();
    } catch (error) {
      toast(error.message);
      target.disabled = false;
    }
  }
});

// Drag a lesson to another day; it keeps its time.
document.addEventListener("dragstart", (event) => {
  const item = event.target.closest?.("[data-th-drag]");
  if (!item) return;
  event.dataTransfer.setData("text/plain", item.dataset.thDrag);
  event.dataTransfer.effectAllowed = "move";
  item.classList.add("is-dragging");
});
document.addEventListener("dragend", (event) => event.target.closest?.("[data-th-drag]")?.classList.remove("is-dragging"));
document.addEventListener("dragover", (event) => {
  const day = event.target.closest?.("[data-th-drop]");
  if (!day || currentRoute() !== "teach-timetable") return;
  event.preventDefault();
  day.classList.add("is-drop");
});
document.addEventListener("dragleave", (event) => event.target.closest?.("[data-th-drop]")?.classList.remove("is-drop"));
document.addEventListener("drop", async (event) => {
  const day = event.target.closest?.("[data-th-drop]");
  if (!day || currentRoute() !== "teach-timetable") return;
  event.preventDefault();
  day.classList.remove("is-drop");
  const lesson = findLesson(event.dataTransfer.getData("text/plain"));
  if (!lesson || itemDay(lesson) === day.dataset.thDrop) return;
  const old = new Date(lesson.at);
  const when = parseDay(day.dataset.thDrop);
  when.setHours(old.getHours(), old.getMinutes(), 0, 0);
  try {
    await moveLesson(lesson.id, when);
    refresh();
  } catch (error) { toast(error.message); }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-th-form]");
  if (!form) return;
  const kind = form.dataset.thForm;
  if (!["plan-new", "plan-edit", "plan-share", "goal", "goal-suggest", "goal-link", "quick-lesson", "lesson-done", "log-activity", "lesson-move"].includes(kind)) return;
  event.preventDefault();
  const body = formObject(form);
  const plan = chosenPlan();
  await busy(form.querySelector("[type=submit]"), async () => {
    try {
      let message = "";
      if (kind === "plan-new") {
        const result = await api("/api/teach/plans", { method: "POST", body: JSON.stringify({ learnerId: state.learner.id, ...body }) });
        sessionStorage.setItem("edupilotTeachPlan", result.id);
        message = result.message;
      } else if (kind === "plan-edit") {
        message = (await api(`/api/teach/plans/${plan.id}`, { method: "PATCH", body: JSON.stringify(body) })).message;
      } else if (kind === "plan-share") {
        const sharedWith = new FormData(form).getAll("teacher").map(Number);
        message = (await api(`/api/teach/plans/${plan.id}`, { method: "PATCH", body: JSON.stringify({ sharedWith }) })).message;
      } else if (kind === "goal") {
        const goal = { subjectName: body.subjectName, title: body.title, targetDate: body.targetDate || "", status: body.status, notes: body.notes };
        message = form.dataset.id
          ? (await api(`/api/teach/goals/${form.dataset.id}`, { method: "PATCH", body: JSON.stringify(goal) })).message
          : (await api(`/api/teach/plans/${plan.id}/goals`, { method: "POST", body: JSON.stringify(goal) })).message;
      } else if (kind === "goal-suggest") {
        const picks = new FormData(form).getAll("pick").map(Number);
        if (!picks.length) return setStatus("Tick at least one goal.");
        const goals = picks.map((index) => suggestion[index]).filter(Boolean)
          .map((goal) => ({ subjectName: goal.subjectName, subjectId: goal.subjectId, chapterId: goal.chapterId, title: goal.title, targetDate: goal.targetDate }));
        message = (await api(`/api/teach/plans/${plan.id}/goals`, { method: "POST", body: JSON.stringify({ goals }) })).message;
      } else if (kind === "goal-link") {
        message = (await api(`/api/teach/goals/${form.dataset.goal}/links`, { method: "POST", body: JSON.stringify({ kind: form.dataset.kind, refId: body.refId }) })).message;
      } else if (kind === "quick-lesson") {
        const learnerId = Number(form.dataset.learner);
        const goal = modalGoals.find((item) => item.id === body.goalId) || null;
        const when = new Date(`${body.day}T${body.time}`);
        if (Number.isNaN(when.getTime())) return setStatus("Choose the day and time.");
        setStatus("Saving the lesson…");
        const lesson = {
          title: body.title, lessonType: "home_activity", durationMinutes: Number(body.minutes), learnerIds: [learnerId],
          subjectName: body.subjectName, privateNotes: body.notes || "",
          ...(goal?.chapterId ? { chapterId: goal.chapterId, objectiveIds: goal.objectiveIds || [] } : {}),
        };
        const created = await api("/api/lesson-plans", { method: "POST", body: JSON.stringify(lesson) });
        await api(`/api/lesson-plans/${created.id}/schedule`, { method: "POST", body: JSON.stringify({ scheduledAt: when.toISOString() }) });
        if (goal) await api(`/api/teach/goals/${goal.id}/links`, { method: "POST", body: JSON.stringify({ kind: "lesson", refId: created.id }) });
        message = `Lesson added for ${formatWhen(when.toISOString())}.`;
      } else if (kind === "lesson-done") {
        const learnerId = Number(form.dataset.learner);
        if (["scheduled", "missed"].includes(form.dataset.status)) {
          await api(`/api/lesson-plans/${form.dataset.lesson}/taught`, { method: "POST", body: JSON.stringify({ result: body.result, parentNote: body.note || "", attendance: { [learnerId]: "present" } }) });
        }
        await api("/api/teach/log", { method: "POST", body: JSON.stringify({ learnerId, day: form.dataset.day, subjectName: body.subjectName || "Other", title: body.title, minutes: Number(body.minutes), status: "done", planId: form.dataset.lesson, note: body.note || "" }) });
        message = `Done · ${minutesText(body.minutes)} logged.`;
      } else if (kind === "log-activity") {
        message = (await api("/api/teach/log", { method: "POST", body: JSON.stringify({ learnerId: Number(form.dataset.learner), day: body.day, subjectName: body.subjectName, title: body.title, minutes: Number(body.minutes), status: "done", goalId: body.goalId || null, note: body.note || "" }) })).message;
      } else if (kind === "lesson-move") {
        await moveLesson(form.dataset.lesson, new Date(body.when));
      }
      closeModal();
      if (message) toast(message);
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  });
});
