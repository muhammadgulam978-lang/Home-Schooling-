const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const state = {
  admin: null,
  learners: [],
  events: [],
  google: null,
  audit: [],
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  editingEventId: null,
  socket: null,
  reconnectDelay: 1000,
  toastTimer: null,
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function showToast(message, isError = false) {
  window.clearTimeout(state.toastTimer);
  toast.textContent = message;
  toast.classList.toggle("toast-error", isError);
  toast.classList.add("toast-visible");
  state.toastTimer = window.setTimeout(() => toast.classList.remove("toast-visible"), 4500);
}

function renderLogin(message = "") {
  app.innerHTML = `
    <main class="auth-layout">
      <section class="auth-card">
        <div class="brand-mark" aria-hidden="true">HS</div>
        <p class="eyebrow">STANDALONE HOMESCHOOL SERVICE</p>
        <h1>Home School admin</h1>
        <p class="muted">Manage your learners, schedule and attendance in a separate workspace.</p>
        ${message ? `<p class="inline-error" role="alert">${escapeHtml(message)}</p>` : ""}
        <form data-form="login" class="stack-form">
          <label>Email address<input name="email" type="email" autocomplete="username" maxlength="320" required></label>
          <label>Password<input name="password" type="password" autocomplete="current-password" maxlength="200" required></label>
          <button class="button button-primary" type="submit">Sign in</button>
        </form>
        <p class="footnote">Admin accounts are created by the service operator; there is no public signup.</p>
      </section>
    </main>`;
}

function localInputValue(value) {
  const date = value ? new Date(value) : new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function defaultStartValue() {
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  return localInputValue(nextHour);
}

function monthRange(date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  first.setDate(first.getDate() - first.getDay());
  last.setDate(last.getDate() + (6 - last.getDay()));
  last.setDate(last.getDate() + 1);
  return { from: first, to: last };
}

function formatMonth(date) {
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(date);
}

function formatEventDate(value, timezone) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: timezone,
  }).format(new Date(value));
}

function formatEventTime(value, timezone) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

function statusLabel(status) {
  return ({
    local_only: "Home School only",
    pending: "Sync queued",
    synced: "Synced",
    error: "Sync needs attention",
    conflict: "Conflict",
  })[status] || status;
}

function googlePanel() {
  if (!state.google) return "";
  let connection;
  if (!state.google.configured) {
    connection = `<p class="sync-message">Google sync needs OAuth client credentials and a token-encryption key in the service environment.</p>`;
  } else if (state.google.connected) {
    connection = `<p class="sync-message">Connected to <strong>${escapeHtml(state.google.email)}</strong> · ${escapeHtml(state.google.calendarId)}</p>
      <p class="sync-meta">${state.google.lastSyncAt ? `Last sync ${escapeHtml(new Date(state.google.lastSyncAt).toLocaleString())}` : "First sync is pending"}</p>
      ${state.google.lastSyncError ? `<p class="inline-error">${escapeHtml(state.google.lastSyncError)}</p>` : ""}`;
  } else {
    connection = `<p class="sync-message">Connect a dedicated Google Calendar to import and publish Home School events.</p>`;
  }
  const actions = state.google.connected
    ? `<button class="button button-secondary" type="button" data-action="sync-google" ${state.syncing ? "disabled" : ""}>${state.syncing ? "Syncing…" : "Sync now"}</button><button class="button button-quiet" type="button" data-action="disconnect-google">Disconnect</button>`
    : `<a class="button button-secondary ${state.google.configured ? "" : "button-disabled"}" ${state.google.configured ? 'href="/api/google/connect"' : 'aria-disabled="true" tabindex="-1"'}>Connect Google Calendar</a>`;
  return `<section class="sync-card"><div class="sync-copy"><span class="sync-icon" aria-hidden="true">↔</span><div><h2>Google Calendar</h2>${connection}</div></div><div class="sync-actions">${actions}</div></section>`;
}

function renderShell() {
  const route = location.hash.slice(1) || "calendar";
  app.innerHTML = `
    <div class="workspace">
      <aside class="sidebar">
        <a href="#calendar" class="brand-lockup"><span class="brand-mark">HS</span><span><strong>Home School</strong><small>Independent admin service</small></span></a>
        <nav aria-label="Home School admin">
          <a href="#calendar" class="${route === "calendar" ? "nav-active" : ""}">Calendar & attendance</a>
          <a href="#learners" class="${route === "learners" ? "nav-active" : ""}">Learners</a>
          <a href="#audit" class="${route === "audit" ? "nav-active" : ""}">Activity history</a>
        </nav>
        <div class="sidebar-footer"><span>Signed in as</span><strong>${escapeHtml(state.admin.displayName)}</strong><small>${escapeHtml(state.admin.email)}</small><button class="button button-quiet" data-action="logout" type="button">Sign out</button></div>
      </aside>
      <main class="main-content">
        <header class="topbar"><div><p class="eyebrow">HOMESCHOOL ADMINISTRATION</p><h1>${route === "learners" ? "Learners" : route === "audit" ? "Activity history" : "Calendar & attendance"}</h1></div><span class="live-pill"><i></i> Live updates on</span></header>
        ${route === "learners" ? renderLearnersPage() : route === "audit" ? renderAuditPage() : renderCalendarPage()}
      </main>
    </div>`;
}

function renderLearnersPage() {
  const rows = state.learners.map((learner) => `
    <article class="learner-row">
      <div class="learner-avatar">${escapeHtml(learner.displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase())}</div>
      <div class="learner-info"><strong>${escapeHtml(learner.displayName)}</strong><span>${escapeHtml(learner.grade || "Grade not set")}</span></div>
      <span class="badge ${learner.active ? "badge-active" : "badge-muted"}">${learner.active ? "Active" : "Archived"}</span>
      ${learner.active ? `<button class="button button-quiet" type="button" data-action="archive-learner" data-learner-id="${escapeHtml(learner.id)}">Archive</button>` : ""}
    </article>`).join("");
  return `<div class="page-grid">
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">ROSTER</p><h2>Home School learners</h2></div><span class="count-pill">${state.learners.filter((item) => item.active).length} active</span></div>
      <div class="learner-list">${rows || `<p class="empty-state">No learners yet. Add a learner to start planning.</p>`}</div>
    </section>
    <section class="panel form-panel"><div class="panel-heading"><div><p class="eyebrow">ROSTER MANAGEMENT</p><h2>Add a learner</h2></div></div>
      <form data-form="learner" class="stack-form">
        <label>Learner name<input name="displayName" maxlength="120" required></label>
        <label>Grade or age group<input name="grade" maxlength="80" placeholder="Optional"></label>
        <button class="button button-primary" type="submit">Add learner</button>
      </form>
      <p class="footnote">Learner records are stored in this standalone Home School database.</p>
    </section>
  </div>`;
}

function renderAttendance(learner, event) {
  const options = [["", "Not marked"], ["present", "Present"], ["absent", "Absent"], ["excused", "Excused"]];
  return `<form class="attendance-row" data-form="attendance" data-event-id="${escapeHtml(event.id)}" data-learner-id="${escapeHtml(learner.id)}">
    <div><strong>${escapeHtml(learner.name)}</strong><small>${escapeHtml(learner.grade || "Grade not set")}</small></div>
    <select name="status" aria-label="Attendance status for ${escapeHtml(learner.name)}">
      ${options.map(([value, label]) => `<option value="${value}" ${String(learner.attendance || "") === value ? "selected" : ""}>${label}</option>`).join("")}
    </select>
    <input name="note" maxlength="500" value="${escapeHtml(learner.attendanceNote || "")}" placeholder="Optional note" aria-label="Attendance note for ${escapeHtml(learner.name)}">
    <button class="button button-small button-secondary" type="submit">Save</button>
  </form>`;
}

function renderConflict(event) {
  if (!event.hasConflict) return "";
  return `<div class="conflict-box" role="alert"><div><strong>Both calendars changed this event.</strong><p>Google has “${escapeHtml(event.googleConflict?.title || "Untitled event")}”. Choose which version to keep.</p></div>
    <div class="conflict-actions"><button class="button button-small button-secondary" data-action="resolve-conflict" data-event-id="${escapeHtml(event.id)}" data-keep="google">Keep Google</button><button class="button button-small button-primary" data-action="resolve-conflict" data-event-id="${escapeHtml(event.id)}" data-keep="homeschool">Keep Home School</button></div></div>`;
}

function renderEvent(event) {
  const attendees = event.learners.map((learner) => renderAttendance(learner, event)).join("");
  return `<article class="event-card">
    <div class="event-main">
      <div class="event-time"><strong>${escapeHtml(formatEventTime(event.startsAt, event.timezone))}</strong><span>${escapeHtml(formatEventTime(event.endsAt, event.timezone))}</span></div>
      <div class="event-info"><div class="event-title-row"><h3>${escapeHtml(event.title)}</h3><span class="sync-badge sync-${escapeHtml(event.syncStatus)}">${escapeHtml(statusLabel(event.syncStatus))}</span></div>
        <p>${escapeHtml(formatEventDate(event.startsAt, event.timezone))}${event.location ? ` · ${escapeHtml(event.location)}` : ""}</p>
        ${event.description ? `<p class="event-description">${escapeHtml(event.description)}</p>` : ""}
        <p class="learner-names">${event.learners.length ? event.learners.map((learner) => escapeHtml(learner.name)).join(", ") : "No learners assigned"}</p>
      </div>
      <div class="event-actions"><button class="button button-quiet" type="button" data-action="edit-event" data-event-id="${escapeHtml(event.id)}">Edit</button><button class="button button-quiet danger-text" type="button" data-action="delete-event" data-event-id="${escapeHtml(event.id)}">Delete</button></div>
    </div>
    ${event.syncError ? `<p class="sync-error">${escapeHtml(event.syncError)}</p>` : ""}
    ${renderConflict(event)}
    <div class="attendance-panel"><div class="attendance-heading"><h4>Attendance</h4><span>Recorded by Home School admin</span></div>
      ${attendees || `<p class="empty-state compact">Assign at least one learner to record attendance.</p>`}
    </div>
  </article>`;
}

function renderEventForm() {
  const event = state.events.find((item) => item.id === state.editingEventId);
  const activeLearners = state.learners.filter((learner) => learner.active);
  return `<section class="panel form-panel event-form-panel"><div class="panel-heading"><div><p class="eyebrow">${event ? "EDIT EVENT" : "SCHEDULE"}</p><h2>${event ? "Update calendar event" : "Add a calendar event"}</h2></div>${event ? `<button class="button button-quiet" type="button" data-action="cancel-edit">Cancel</button>` : ""}</div>
    ${activeLearners.length ? `<form data-form="event" data-event-id="${event ? escapeHtml(event.id) : ""}" class="stack-form">
      <label>Event title<input name="title" maxlength="180" value="${escapeHtml(event?.title || "")}" required></label>
      <div class="form-pair"><label>Starts<input name="startsAt" type="datetime-local" value="${escapeHtml(event ? localInputValue(event.startsAt) : defaultStartValue())}" required></label><label>Ends<input name="endsAt" type="datetime-local" value="${escapeHtml(event ? localInputValue(event.endsAt) : localInputValue(new Date(new Date(defaultStartValue()).getTime() + 60 * 60000)))}" required></label></div>
      <label>Time zone<input name="timezone" value="${escapeHtml(event?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}" maxlength="80" required></label>
      <label>Location<input name="location" maxlength="240" value="${escapeHtml(event?.location || "")}" placeholder="Optional"></label>
      <label>Description<textarea name="description" rows="3" maxlength="2000">${escapeHtml(event?.description || "")}</textarea></label>
      <fieldset class="learner-picker"><legend>Assign learners</legend>${activeLearners.map((learner) => `<label class="check-row"><input type="checkbox" name="learnerIds" value="${escapeHtml(learner.id)}" ${event?.learners.some((item) => item.id === learner.id) ? "checked" : ""}><span>${escapeHtml(learner.displayName)} <small>${escapeHtml(learner.grade || "")}</small></span></label>`).join("")}</fieldset>
      <button class="button button-primary" type="submit">${event ? "Save changes" : "Create event"}</button>
    </form>` : `<div class="empty-state">Add an active learner before scheduling an event. <a href="#learners">Manage learners</a></div>`}
  </section>`;
}

function renderCalendarPage() {
  const range = monthRange(state.month);
  const events = state.events;
  const eventList = events.map(renderEvent).join("");
  return `<div class="calendar-layout">
    <section class="calendar-column">
      ${googlePanel()}
      <section class="panel calendar-panel">
        <div class="calendar-toolbar"><div><p class="eyebrow">SCHEDULE</p><h2>${escapeHtml(formatMonth(state.month))}</h2></div><div class="month-actions"><button class="icon-button" type="button" data-action="month-prev" aria-label="Previous month">‹</button><button class="button button-quiet" type="button" data-action="month-today">Today</button><button class="icon-button" type="button" data-action="month-next" aria-label="Next month">›</button></div></div>
        <p class="muted">Home School events are stored separately from EduPilot and sync live across this service’s admin sessions.</p>
        <div class="event-list">${eventList || `<p class="empty-state">No events in this period. Add an event or sync Google Calendar.</p>`}</div>
      </section>
    </section>
    ${renderEventForm()}
  </div>`;
}

function renderAuditPage() {
  const rows = state.audit.map((event) => `<article class="audit-row"><div><strong>${escapeHtml(event.action.replaceAll(".", " "))}</strong><p>${escapeHtml(event.targetType)} · ${escapeHtml(event.targetId)}</p></div><div><span>${escapeHtml(event.adminName || "Administrator")}</span><time>${escapeHtml(new Date(event.createdAt).toLocaleString())}</time></div></article>`).join("");
  return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">ADMIN ACTIVITY</p><h2>Recent changes</h2></div></div>${rows || `<p class="empty-state">No activity recorded yet.</p>`}</section>`;
}

async function loadCalendar() {
  const range = monthRange(state.month);
  const query = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() });
  const result = await request(`/api/calendar?${query}`);
  state.events = result.events;
}

async function loadGoogleStatus() {
  state.google = await request("/api/google/status");
}

async function loadWorkspace() {
  const [learners, google] = await Promise.all([
    request("/api/learners"),
    loadGoogleStatus(),
  ]);
  state.learners = learners.learners;
  await loadCalendar();
}

async function loadAudit() {
  const result = await request("/api/audit");
  state.audit = result.events;
}

async function refresh() {
  const route = location.hash.slice(1) || "calendar";
  if (route === "learners") {
    const result = await request("/api/learners");
    state.learners = result.learners;
  } else if (route === "audit") {
    await loadAudit();
  } else {
    await Promise.all([loadCalendar(), loadGoogleStatus()]);
  }
  renderShell();
}

function connectRealtime() {
  if (!state.admin || (state.socket && [WebSocket.CONNECTING, WebSocket.OPEN].includes(state.socket.readyState))) return;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}/ws`);
  state.socket = socket;
  socket.addEventListener("open", () => { state.reconnectDelay = 1000; });
  socket.addEventListener("message", async (message) => {
    let data;
    try { data = JSON.parse(message.data); } catch { return; }
    if (data.type === "calendar-updated" || data.type === "attendance-updated") {
      try {
        await Promise.all([loadCalendar(), loadGoogleStatus()]);
        if ((location.hash.slice(1) || "calendar") === "calendar") renderShell();
        showToast(data.type === "attendance-updated" ? "Attendance updated in another session." : "Calendar updated in another session.");
      } catch (error) {
        showToast(error.message, true);
      }
    } else if (data.type === "learners-updated") {
      try {
        const result = await request("/api/learners");
        state.learners = result.learners;
        if ((location.hash.slice(1) || "calendar") !== "audit") {
          if ((location.hash.slice(1) || "calendar") === "calendar") await loadCalendar();
          renderShell();
        }
      } catch (error) {
        showToast(error.message, true);
      }
    }
  });
  socket.addEventListener("close", () => {
    state.socket = null;
    if (!state.admin) return;
    const delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(15000, state.reconnectDelay * 2);
    window.setTimeout(connectRealtime, delay);
  });
}

async function initialize() {
  const notice = new URLSearchParams(location.search).get("google");
  if (notice) {
    const messages = {
      connected: "Google Calendar connected. Initial sync has started.",
      "not-configured": "Google sync is not configured. Add OAuth and encryption settings to the service environment.",
      cancelled: "Google Calendar connection was cancelled.",
      error: "Google Calendar authorization failed. Check service logs and OAuth configuration.",
    };
    showToast(messages[notice] || "Google Calendar status changed.", notice === "error");
    history.replaceState(null, "", location.pathname + location.hash);
  }
  try {
    const session = await request("/api/session");
    state.admin = session.admin;
    await loadWorkspace();
    renderShell();
    connectRealtime();
  } catch (error) {
    state.admin = null;
    renderLogin(error.status === 401
      ? ""
      : "Could not reach the Home School service. Check that the standalone server is running, then refresh.");
  }
}

app.addEventListener("submit", async (event) => {
  const form = event.target.closest("form");
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const values = Object.fromEntries(data.entries());
  try {
    if (form.dataset.form === "login") {
      const result = await request("/api/auth/login", { method: "POST", body: JSON.stringify(values) });
      state.admin = result.admin;
      await loadWorkspace();
      renderShell();
      connectRealtime();
      return;
    }
    if (form.dataset.form === "learner") {
      await request("/api/learners", { method: "POST", body: JSON.stringify(values) });
      await refresh();
      showToast("Learner added.");
      return;
    }
    if (form.dataset.form === "event") {
      const startsAt = new Date(values.startsAt);
      const endsAt = new Date(values.endsAt);
      const payload = {
        ...values,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        learnerIds: data.getAll("learnerIds"),
      };
      const eventId = form.dataset.eventId;
      if (eventId) {
        payload.expectedUpdatedAt = state.events.find((item) => item.id === eventId)?.updatedAt;
        await request(`/api/calendar/${encodeURIComponent(eventId)}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        await request("/api/calendar", { method: "POST", body: JSON.stringify(payload) });
      }
      state.editingEventId = null;
      await refresh();
      showToast("Calendar event saved.");
      return;
    }
    if (form.dataset.form === "attendance") {
      await request(`/api/calendar/${encodeURIComponent(form.dataset.eventId)}/attendance/${encodeURIComponent(form.dataset.learnerId)}`, {
        method: "PUT",
        body: JSON.stringify({ status: values.status || "unmarked", note: values.note || "" }),
      });
      await refresh();
      showToast("Attendance saved in the Home School admin service.");
    }
  } catch (error) {
    showToast(error.message, true);
  }
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === "logout") {
      await request("/api/auth/logout", { method: "POST", body: "{}" });
      state.admin = null;
      state.socket?.close();
      state.socket = null;
      renderLogin();
    } else if (action === "archive-learner") {
      if (!window.confirm("Archive this learner? Existing events and attendance are preserved.")) return;
      await request(`/api/learners/${encodeURIComponent(button.dataset.learnerId)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: false }),
      });
      await refresh();
      showToast("Learner archived; historic attendance remains available.");
    } else if (action === "edit-event") {
      state.editingEventId = button.dataset.eventId;
      renderShell();
    } else if (action === "cancel-edit") {
      state.editingEventId = null;
      renderShell();
    } else if (action === "delete-event") {
      if (!window.confirm("Delete this event from Home School and cancel its Google Calendar copy if connected?")) return;
      await request(`/api/calendar/${encodeURIComponent(button.dataset.eventId)}`, { method: "DELETE" });
      await refresh();
      showToast("Event deleted. Google sync status is shown on the calendar.");
    } else if (action === "month-prev" || action === "month-next" || action === "month-today") {
      if (action === "month-prev") state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1);
      if (action === "month-next") state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1);
      if (action === "month-today") state.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      await refresh();
    } else if (action === "sync-google") {
      state.syncing = true;
      renderShell();
      const result = await request("/api/google/sync", { method: "POST", body: "{}" });
      state.google = result.google;
      await loadCalendar();
      state.syncing = false;
      renderShell();
      showToast("Google Calendar sync completed.");
    } else if (action === "disconnect-google") {
      if (!window.confirm("Revoke Google Calendar access and disconnect this service?")) return;
      await request("/api/google/disconnect", { method: "POST", body: "{}" });
      await Promise.all([loadGoogleStatus(), loadCalendar()]);
      renderShell();
      showToast("Google Calendar disconnected.");
    } else if (action === "resolve-conflict") {
      const keep = button.dataset.keep;
      await request(`/api/calendar/${encodeURIComponent(button.dataset.eventId)}/resolve-conflict`, {
        method: "POST",
        body: JSON.stringify({ keep }),
      });
      await refresh();
      showToast(`Kept the ${keep === "google" ? "Google Calendar" : "Home School"} version.`);
    }
  } catch (error) {
    state.syncing = false;
    renderShell();
    showToast(error.message, true);
  }
});

window.addEventListener("hashchange", () => {
  state.editingEventId = null;
  refresh().catch((error) => showToast(error.message, true));
});

initialize();
