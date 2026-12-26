// A68 Timetable and attendance (Parent portal): each linked child's week, and an attendance register
// built from real records — lessons (marked by the teacher or parent), live classes (joined or not)
// and home activities from Teach. Server: GET /api/teach/attendance (home-teaching-routes.js).
import { icon, escapeHtml } from "../utils.js";
import { epBadge, epEmptyState, epStat } from "../components/ui-kit.js";
import {
  api, toast, currentRoute, role, teachShell, hero, messageCard, errorCard, loading, modalFrame, setModal, closeModal, setStatus,
  loadLearners, chosenLearner, chooseLearner, learnerPicker, dayKey, todayKey, parseDay, addDays, mondayOf, formatDay, formatTime,
  minutesText, busy,
} from "../components/teach-common.js";
import { registerDownload, downloadButton, block, chart } from "../components/document-download.js";

export const attendanceRoutes = new Set(["timetable-attendance"]);

const title = "Timetable and attendance";
const subtitle = "EVERY LESSON AND LIVE CLASS · WHO WAS THERE";
const state = { tab: "timetable", weekStart: null, month: null, learners: [], learner: null, data: null, error: null };
let loadToken = 0;

const statusInfo = {
  present: ["Present", "green", "circle-check"],
  absent: ["Absent", "red", "close"],
  excused: ["Excused", "purple", "info"],
  not_marked: ["Not marked", "slate", "circle-dot"],
  not_held: ["Didn't take place", "slate", ""],
  skipped: ["Skipped", "orange", ""],
  upcoming: ["Upcoming", "blue", "clock"],
  in_progress: ["Live now", "purple", "video"],
};
const kindInfo = { lesson: ["Lesson", "presentation", "blue"], live: ["Live class", "video", "purple"], activity: ["Home activity", "clock", "teal"] };
const statusBadge = (status) => {
  const [label, tone, iconName] = statusInfo[status] || statusInfo.not_marked;
  return epBadge(label, tone, iconName);
};

function range() {
  if (state.tab === "timetable") {
    const start = state.weekStart || dayKey(mondayOf());
    return { start, end: dayKey(addDays(parseDay(start), 6)) };
  }
  const month = state.month || todayKey().slice(0, 7);
  const [year, number] = month.split("-").map(Number);
  return { start: `${month}-01`, end: dayKey(new Date(year, number, 0)) };
}

export async function renderAttendancePage({ quiet = false } = {}) {
  if (role() !== "parent") return false;
  const token = ++loadToken;
  if (!quiet) teachShell(title, subtitle, loading());
  try {
    state.learners = await loadLearners();
    state.learner = chosenLearner(state.learners);
    state.error = null;
    if (state.learner) {
      const { start, end } = range();
      state.data = await api(`/api/teach/attendance?learnerId=${state.learner.id}&start=${start}&end=${end}`);
    }
  } catch (error) {
    state.error = error;
  }
  if (token !== loadToken || !attendanceRoutes.has(currentRoute())) return true;
  if (state.error) teachShell(title, subtitle, errorCard(state.error));
  else if (!state.learner) {
    teachShell(title, subtitle, messageCard("Add your child first", "Link or create your child's account in Child access. Their lessons, live classes and attendance then appear here.",
      '<a class="ep-button ep-button-primary" href="#family-setup">Open Child access</a>'));
  } else teachShell(title, subtitle, view());
  return true;
}

const refresh = () => void renderAttendancePage({ quiet: true });

export function handleAttendanceRealtime(message) {
  if (!attendanceRoutes.has(currentRoute()) || role() !== "parent") return;
  if (["teach-updated", "lesson-plans-updated", "schoolwork-updated"].includes(message.type) || String(message.type).startsWith("live-class-")) {
    if (!document.querySelector("[data-th-modal-host] .cl-modal")) refresh();
  }
}

function view() {
  const tabs = [["timetable", "Timetable", "calendar"], ["attendance", "Attendance", "clipboard-check"]];
  return `${hero("calendar-check", title, `${state.learner.name}'s lessons and live classes, and whether they attended. Teachers mark attendance when they finish a lesson; live classes count as attended when your child joined.`)}
    <div class="ep-card lh-bar">
      <div class="lh-tabs">${tabs.map(([key, label, iconName]) => `<button class="lh-tab ${state.tab === key ? "is-active" : ""}" type="button" data-at-tab="${key}" ${state.tab === key ? 'aria-current="page"' : ""}>${icon(iconName)}${label}</button>`).join("")}</div>
      ${learnerPicker(state.learners, state.learner)}
    </div>
    ${state.tab === "timetable" ? timetableView() : attendanceView()}`;
}

function sessionCard(item) {
  const [label, iconName, tone] = kindInfo[item.kind];
  return `<article class="lw-item th-week-item ep-tone-${tone} ${item.status === "absent" ? "is-missed" : ""}">
    <span class="lw-item-top">${icon(iconName)}${label}${item.at ? `<time>${formatTime(item.at)}</time>` : ""}</span>
    <strong>${escapeHtml(item.title)}</strong>
    <small>${escapeHtml([item.subjectName, item.with, minutesText(item.plannedMinutes)].filter(Boolean).join(" · "))}</small>
    ${statusBadge(item.status)}
    ${item.reason ? `<small class="at-reason">${icon("message")}${escapeHtml(item.reason)}</small>` : ""}
  </article>`;
}

function timetableView() {
  const { start, end } = range();
  const days = Array.from({ length: 7 }, (_, index) => dayKey(addDays(parseDay(start), index)));
  const { sessions, summary } = state.data;
  const scheduled = sessions.filter((item) => item.kind !== "activity");
  return `<section class="ep-card lw-head">
      <div class="lw-range">
        <button class="ep-icon-button" type="button" data-at-week="-7" aria-label="Previous week">${icon("arrow")}</button>
        <h2>${escapeHtml(formatDay(start, { day: "numeric", month: "short" }))} – ${escapeHtml(formatDay(end, { day: "numeric", month: "short", year: "numeric" }))}</h2>
        <button class="ep-icon-button lw-next" type="button" data-at-week="7" aria-label="Next week">${icon("arrow")}</button>
        <button class="ep-button ep-button-secondary" type="button" data-at-week="0">This week</button>
      </div>
      <p class="cl-muted th-note">${icon("calendar")}${scheduled.length} session${scheduled.length === 1 ? "" : "s"} · attended ${summary.present} · ${minutesText(summary.minutes)} learning</p>
    </section>
    <div class="lw-grid th-week">${days.map((day) => {
      const own = sessions.filter((item) => item.day === day);
      return `<section class="lw-day ${day === todayKey() ? "is-today" : ""}">
        <header><span>${escapeHtml(formatDay(day, { weekday: "short" }))}</span><strong>${parseDay(day).getDate()}</strong></header>
        ${own.length ? own.map(sessionCard).join("") : '<p class="lw-free">Free</p>'}
      </section>`;
    }).join("")}</div>
    <p class="cl-muted th-note">${icon("info")}To add or move home lessons, use <a href="#teach-timetable">Teach → Timetable</a>. Teachers' lessons and live classes are set by the teacher.</p>`;
}

function monthGrid(sessions, month) {
  const [year, number] = month.split("-").map(Number);
  const first = new Date(year, number - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = new Date(year, number, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, index) => dayKey(new Date(year, number - 1, index + 1)))];
  return `<div class="at-month" role="table" aria-label="Attendance by day">
    ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => `<span class="at-month-head" role="columnheader">${name}</span>`).join("")}
    ${cells.map((day) => {
      if (!day) return '<span class="at-day is-blank"></span>';
      const own = sessions.filter((item) => item.day === day);
      const marks = ["present", "absent", "excused"].map((status) => [status, own.filter((item) => item.status === status).length]).filter(([, value]) => value);
      const label = marks.map(([status, value]) => `${value} ${statusInfo[status][0].toLowerCase()}`).join(", ") || "nothing recorded";
      return `<span class="at-day ${day === todayKey() ? "is-today" : ""}" role="cell" title="${escapeHtml(formatDay(day))}: ${label}" aria-label="${escapeHtml(formatDay(day))}: ${label}">
        <b>${parseDay(day).getDate()}</b><span class="at-dots">${marks.map(([status, value]) => `<i class="at-dot is-${status}">${value > 1 ? value : ""}</i>`).join("")}</span></span>`;
    }).join("")}
  </div>`;
}

function registerRow(item) {
  const [label] = kindInfo[item.kind];
  let action = "";
  if (item.status === "absent" && item.kind !== "activity") action = `<button class="ep-button ep-button-secondary" type="button" data-at-excuse="${item.id}" data-kind="${item.kind}">${icon("message")}Add reason</button>`;
  else if (item.status === "excused") action = `<button class="ep-button ep-button-ghost" type="button" data-at-unexcuse="${item.id}" data-kind="${item.kind}">${icon("close")}Remove reason</button>`;
  else if (item.status === "not_marked" && item.home) action = `<a class="ep-button ep-button-ghost" href="#teach-timetable">${icon("check")}Mark in Timetable</a>`;
  return `<tr>
    <td>${escapeHtml(formatDay(item.day, { weekday: "short", day: "numeric", month: "short" }))}${item.at ? `<small>${formatTime(item.at)}</small>` : ""}</td>
    <td><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml([label, item.subjectName].join(" · "))}</small>${item.reason ? `<small class="at-reason">${icon("message")}${escapeHtml(item.reason)}</small>` : ""}</td>
    <td>${escapeHtml(item.with || "")}</td>
    <td>${statusBadge(item.status)}${item.status === "present" && item.minutes ? `<small>${minutesText(item.minutes)}</small>` : ""}</td>
    <td class="th-no-print">${action}</td>
  </tr>`;
}

function attendanceView() {
  const month = state.month || todayKey().slice(0, 7);
  const [year, number] = month.split("-").map(Number);
  const { sessions, summary } = state.data;
  const past = sessions.filter((item) => item.status !== "upcoming");
  const monthName = new Date(year, number - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return `<section class="ep-card lw-head th-no-print">
      <div class="lw-range">
        <button class="ep-icon-button" type="button" data-at-month="-1" aria-label="Previous month">${icon("arrow")}</button>
        <h2>${escapeHtml(monthName)}</h2>
        <button class="ep-icon-button lw-next" type="button" data-at-month="1" aria-label="Next month">${icon("arrow")}</button>
        <button class="ep-button ep-button-secondary" type="button" data-at-month="0">This month</button>
      </div>
      <div class="cl-actions">
        ${downloadButton("attendance", { disabled: !past.length })}
      </div>
    </section>
    <div class="th-print-head"><h2>${escapeHtml(state.learner.name)} · Attendance · ${escapeHtml(monthName)}</h2><p>${state.learner.grade ? `${escapeHtml(state.learner.grade)} · ` : ""}Printed ${escapeHtml(formatDay(todayKey()))}</p></div>
    <div class="ep-stats th-report-stats">
      ${epStat({ value: summary.rate === null ? "–" : `${summary.rate}%`, label: "Attendance rate", iconName: "chart", tone: "blue" })}
      ${epStat({ value: String(summary.present), label: "Present", iconName: "circle-check", tone: "green" })}
      ${epStat({ value: String(summary.absent), label: "Absent", iconName: "close", tone: "orange" })}
      ${epStat({ value: String(summary.excused), label: "Excused", iconName: "info", tone: "purple" })}
    </div>
    <div class="at-grid">
      <section class="ep-card at-card"><h4 class="th-subhead">${icon("calendar")}By day</h4>${monthGrid(sessions, month)}
        <p class="at-legend"><span><i class="at-dot is-present"></i>Present</span><span><i class="at-dot is-absent"></i>Absent</span><span><i class="at-dot is-excused"></i>Excused</span></p></section>
      <section class="ep-card at-card"><h4 class="th-subhead">${icon("book-open")}By subject</h4>
        ${summary.bySubject.length ? `<ul class="th-bars">${summary.bySubject.map((row) => `<li><span>${escapeHtml(row.subject)}</span><span class="th-bar"><i style="width:${Math.max(4, Math.round((row.present / row.total) * 100))}%"></i></span><strong>${row.present}/${row.total}</strong></li>`).join("")}</ul>` : '<p class="cl-muted">Nothing recorded this month yet.</p>'}
        <p class="cl-muted th-note">${minutesText(summary.minutes)} learning on ${summary.learningDays} day${summary.learningDays === 1 ? "" : "s"}${summary.notMarked ? ` · ${summary.notMarked} not marked yet` : ""}${summary.notHeld ? ` · ${summary.notHeld} didn't take place` : ""}</p></section>
    </div>
    <section class="ep-card at-card"><h4 class="th-subhead">${icon("clipboard-check")}Register</h4>
      ${past.length ? `<div class="at-table-wrap"><table class="at-table"><thead><tr><th>Date</th><th>Session</th><th>With</th><th>Attendance</th><th class="th-no-print"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${[...past].reverse().map(registerRow).join("")}</tbody></table></div>`
        : epEmptyState({ title: "Nothing recorded this month", text: "Lessons and live classes appear here once they have taken place." })}
      <p class="cl-muted at-foot">Excused absences don't lower the attendance rate. This register comes from the family's and teachers' own records; it is not an official school register.</p>
    </section>`;
}

function excuseModal(item) {
  setModal(modalFrame("Reason for the absence", item.title.toUpperCase(), `<form class="cl-form" data-at-form="excuse" data-id="${item.id}" data-kind="${item.kind}">
    <p class="cl-muted">${escapeHtml(formatDay(item.day))}${item.with ? ` · ${escapeHtml(item.with)}` : ""}. The absence then counts as excused${item.home ? "" : ", and the teacher sees the reason"}.</p>
    <label class="ep-field"><span>Reason</span><textarea name="note" rows="3" minlength="3" maxlength="500" required placeholder="For example: unwell, family event, power cut">${escapeHtml(item.reason || "")}</textarea></label>
    <div class="cl-form-actions"><button class="ep-button ep-button-primary" type="submit">${icon("check")}Save reason</button></div>
  </form>`));
}

registerDownload("attendance", () => {
  const month = state.month || todayKey().slice(0, 7);
  const [year, number] = month.split("-").map(Number);
  const monthName = new Date(year, number - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const { sessions, summary } = state.data;
  return {
    title: `Attendance · ${state.learner.name}`,
    subtitle: monthName,
    fileName: `Attendance - ${state.learner.name} - ${month}`,
    meta: [["Learner", state.learner.name], ["Class", state.learner.grade || ""]],
    blocks: [
      block.stats([["Attendance rate", summary.rate === null ? "–" : `${summary.rate}%`], ["Present", summary.present], ["Absent", summary.absent], ["Excused", summary.excused]]),
      block.charts(
        chart.donut("Sessions this month", [["Present", summary.present, "good"], ["Absent", summary.absent, "bad"], ["Excused", summary.excused, "neutral"]]),
        chart.bars("Present by subject", summary.bySubject.filter((row) => row.total).map((row) => [row.subject, (row.present / row.total) * 100, `${row.present} of ${row.total}`]), { max: 100, tone: "good" })),
      ...block.section("By subject", block.table(["Subject", "Present", "Sessions"], summary.bySubject.map((row) => [row.subject, row.present, row.total]))),
      ...block.section("Register", block.table(["Date", "Time", "Session", "Type", "Subject", "With", "Attendance", "Minutes", "Reason"], sessions.filter((item) => item.status !== "upcoming").map((item) => [
        item.day, formatTime(item.at), item.title, kindInfo[item.kind][0], item.subjectName || "", item.with || "", statusInfo[item.status]?.[0] || item.status, item.minutes || "", item.reason || ""]), { primary: true })),
    ],
    footer: "Excused absences don't lower the attendance rate. This register comes from the family's and teachers' own records; it is not an official school register.",
  };
});

const findSession = (id, kind) => state.data?.sessions.find((item) => item.id === id && item.kind === kind);

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  if (!target || !attendanceRoutes.has(currentRoute()) || role() !== "parent") return;
  const data = target.dataset;
  if ("thClose" in data) return closeModal();
  if ("thRetry" in data) return void renderAttendancePage();
  if (data.atTab) {
    state.tab = data.atTab;
    return void renderAttendancePage({ quiet: true });
  }
  if (data.atWeek !== undefined) {
    const step = Number(data.atWeek);
    state.weekStart = step === 0 ? dayKey(mondayOf()) : dayKey(addDays(parseDay(range().start), step));
    return refresh();
  }
  if (data.atMonth !== undefined) {
    const step = Number(data.atMonth);
    const [year, number] = (state.month || todayKey().slice(0, 7)).split("-").map(Number);
    state.month = step === 0 ? todayKey().slice(0, 7) : dayKey(new Date(year, number - 1 + step, 1)).slice(0, 7);
    return refresh();
  }
  if (data.atExcuse) {
    const item = findSession(data.atExcuse, data.kind);
    if (item) excuseModal(item);
    return;
  }
  if (data.atUnexcuse) {
    if (!window.confirm("Remove the reason? It counts as an absence again.")) return;
    await busy(target, async () => {
      try {
        toast((await api(`/api/teach/attendance/excuse?learnerId=${state.learner.id}&kind=${data.kind}&refId=${data.atUnexcuse}`, { method: "DELETE" })).message);
        refresh();
      } catch (error) { toast(error.message); }
    });
  }
});

document.addEventListener("change", (event) => {
  if (!attendanceRoutes.has(currentRoute()) || role() !== "parent") return;
  if (event.target.matches("[data-th-learner]")) {
    chooseLearner(event.target.value);
    refresh();
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-at-form]");
  if (!form) return;
  event.preventDefault();
  await busy(form.querySelector("[type=submit]"), async () => {
    try {
      const result = await api("/api/teach/attendance/excuse", {
        method: "PUT",
        body: JSON.stringify({ learnerId: state.learner.id, kind: form.dataset.kind, refId: form.dataset.id, note: new FormData(form).get("note") }),
      });
      closeModal();
      toast(result.message);
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  });
});
