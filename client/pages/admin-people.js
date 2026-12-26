import { icon, escapeHtml, classText } from "../utils.js";
import { epAvatar, epBadge, epStat } from "../components/ui-kit.js";
import { registerDownload, downloadButton, block, chart, tally } from "../components/document-download.js";

/* Admin and Super Admin people screens: Teachers, Tutors, Parents, Students.
   Search, filters, sort, paging, export, and per-row View profile,
   Message and Suspend / Reactivate. */

export const peopleRoutes = {
  "people-teachers": { role: "teacher", title: "Teachers", singular: "teacher", iconName: "presentation" },
  "people-tutors": { role: "tutor", title: "Tutors", singular: "tutor", iconName: "book-open" },
  "people-parents": { role: "parent", title: "Parents", singular: "parent", iconName: "people" },
  "people-students": { role: "student", title: "Students", singular: "student", iconName: "graduation-cap" },
};

const defaultFilters = () => ({ q: "", status: "all", source: "all", sort: "newest", page: 1 });
const filtersByRoute = {};

export function peopleFilters(route) {
  filtersByRoute[route] ??= defaultFilters();
  return filtersByRoute[route];
}

export function setPeopleFilters(route, changes) {
  Object.assign(peopleFilters(route), changes);
}

function queryString(route, extra = {}) {
  const filters = peopleFilters(route);
  return new URLSearchParams({
    role: peopleRoutes[route].role,
    q: filters.q,
    status: filters.status,
    source: filters.source,
    sort: filters.sort,
    page: String(filters.page),
    ...extra,
  }).toString();
}

export function peopleQuery(route) {
  return `/api/admin/people?${queryString(route)}`;
}

// Reads the server's CSV of the whole filtered list (every page), which is also what the audit log records.
function readCsv(text) {
  const rows = [[]];
  for (const [, quoted, plain, end] of text.replace(/^\uFEFF/, "").matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end !== ",") rows.push([]);
  }
  return rows.filter((row) => row.length > 1);
}

registerDownload("people", async ({ id: route }) => {
  const response = await fetch(`/api/admin/people?${queryString(route, { format: "csv", page: "1" })}`, { credentials: "same-origin" });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "The list couldn't be loaded.");
  const [head, ...rows] = readCsv(await response.text());
  const day = (value) => (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : value);
  const column = (name) => head.indexOf(name);
  const counts = (at, none) => (at < 0 ? [] : Object.entries(tally(rows, (row) => row[at] || none)).sort((a, b) => b[1] - a[1]));
  return {
    title: peopleRoutes[route].title,
    subtitle: `${rows.length} ${rows.length === 1 ? "account" : "accounts"} · ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`,
    fileName: `EduPilot ${peopleRoutes[route].title}`,
    blocks: [block.charts(
      chart.donut("Accounts", counts(column("Active"), "No").map(([active, count]) => (active === "Yes" ? ["Active", count, "good"] : ["Suspended", count, "warn"]))),
      chart.bars("How they joined", counts(column("How they joined"), "not_recorded").map(([name, count]) => [sourceLabels[name] || name, count]), { tone: "two" })),
    block.table(head, rows.map((row) => row.map((value) => day(sourceLabels[value] || value))), { primary: true })],
  };
});

const sourceLabels = {
  qr_code: "QR code", social_media: "Social media", referral: "Referral", direct: "Direct / other",
  parent_added: "Added by parent or admin", not_recorded: "Not recorded",
};

function option(value, label, selected) {
  return `<option value="${escapeHtml(value)}" ${String(selected) === String(value) ? "selected" : ""}>${escapeHtml(label)}</option>`;
}

function shortDate(value) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

function roleDetail(role, person) {
  if (role === "teacher" || role === "tutor") {
    const parts = [person.subject, person.qualification, person.experienceYears != null ? `${person.experienceYears} yrs` : ""].filter(Boolean);
    return `<td>${parts.length ? escapeHtml(parts.join(" · ")) : '<span class="ep-people-muted">Not provided</span>'}${person.secondaryRole ? `<br><small>Also ${escapeHtml(person.secondaryRole)}</small>` : ""}</td>
      <td>${Number(person.learners || 0)} learners<br><small>${Number(person.classes || 0)} live classes</small></td>`;
  }
  if (role === "parent") {
    return `<td>${Number(person.children || 0)} ${Number(person.children) === 1 ? "child" : "children"}</td>`;
  }
  const grade = [person.grade ? classText(person.grade) : "", person.board].filter(Boolean).join(" · ");
  return `<td>${grade ? escapeHtml(grade) : '<span class="ep-people-muted">Not set</span>'}</td>
    <td>${person.guardianId ? `<button class="ep-people-link" type="button" data-action="open-applicant-profile" data-user-id="${escapeHtml(person.guardianId)}">${escapeHtml(person.guardianName)}</button>` : '<span class="ep-people-muted">Not linked</span>'}</td>`;
}

function roleHeadings(role) {
  if (role === "teacher" || role === "tutor") return "<th>Subject and qualification</th><th>Teaching</th>";
  if (role === "parent") return "<th>Children</th>";
  return "<th>Grade and board</th><th>Parent / guardian</th>";
}

function renderMessageForm(person) {
  if (!person) return "";
  return `<section class="ep-card ep-panel-body ep-people-message">
    <form class="ep-form" data-form="applicant-message" data-user-id="${escapeHtml(person.id)}">
      <h3>${icon("mail")}<span>Message ${escapeHtml(person.name)}</span></h3>
      <div class="ep-fields">
        <label class="ep-field"><span>Title</span><input name="title" maxlength="120" required></label>
        <label class="ep-field"><span>Message</span><textarea name="body" rows="3" maxlength="2000" required></textarea></label>
      </div>
      <div class="ep-form-footer"><p class="mock-feedback" role="status" aria-live="polite"></p>
        <button class="ep-button ep-button-secondary" type="button" data-action="cancel-applicant-message">Cancel</button>
        <button class="ep-button ep-button-primary" type="submit">${icon("mail")}Send message</button></div>
    </form>
  </section>`;
}

export function renderPeoplePage(route, data, { selfId, messageTargetId }) {
  const config = peopleRoutes[route];
  const filters = peopleFilters(route);
  const { counts } = data;
  const scopeNote = data.scope === "system" ? "All organizations" : "Your organization";
  const stats = [
    [counts.total, `Total ${config.title.toLowerCase()}`, config.iconName, "blue"],
    [counts.active, "Active", "circle-check", "green"],
    [counts.suspended, "Suspended", "lock", "slate"],
    [counts.last30Days, "Joined in the last 30 days", "user-plus", "teal"],
  ].map(([value, label, iconName, tone]) => epStat({ value: Number(value || 0).toLocaleString(), label, iconName, tone })).join("");

  const rows = data.people.map((person) => `<tr>
      <td><div class="ep-people-person">${epAvatar(person.name)}<span><button class="ep-people-link ep-people-name" type="button" data-action="open-applicant-profile" data-user-id="${escapeHtml(person.id)}">${escapeHtml(person.name)}</button><small>${escapeHtml(person.email)}</small>${data.scope === "system" ? `<small>${escapeHtml(person.organization || "")}</small>` : ""}</span></div></td>
      ${roleDetail(config.role, person)}
      <td>${escapeHtml(sourceLabels[person.source] || person.source)}${person.sourceDetail ? `<br><small>${escapeHtml(person.sourceDetail)}</small>` : ""}</td>
      <td>${shortDate(person.createdAt)}<br><small>${person.lastSignInAt ? `Last sign-in ${shortDate(person.lastSignInAt)}` : "Never signed in"}</small></td>
      <td>${person.isActive ? epBadge("Active", "green") : epBadge("Suspended", "slate")}</td>
      <td><div class="ep-people-actions">
        <button class="ep-button ep-button-primary ep-people-btn" type="button" data-action="open-applicant-profile" data-user-id="${escapeHtml(person.id)}">${icon("user-round")}View profile</button>
        <button class="ep-icon-button" type="button" data-action="message-applicant" data-user-id="${escapeHtml(person.id)}" aria-label="Message ${escapeHtml(person.name)}" title="Message">${icon("mail")}</button>
        ${person.id === selfId ? "" : `<button class="ep-icon-button ${person.isActive ? "is-danger" : ""}" type="button" data-action="toggle-user-active" data-user-id="${escapeHtml(person.id)}" data-next-active="${String(!person.isActive)}" aria-label="${person.isActive ? "Suspend" : "Reactivate"} ${escapeHtml(person.name)}" title="${person.isActive ? "Suspend account" : "Reactivate account"}">${icon(person.isActive ? "lock" : "refresh")}</button>`}
      </div></td>
    </tr>`).join("");

  const pages = Math.max(1, Math.ceil(data.matchCount / data.pageSize));
  const first = data.matchCount ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = Math.min(data.page * data.pageSize, data.matchCount);
  const pager = `<div class="ep-people-pager">
    <span>${first ? `Showing ${first}–${last} of ${data.matchCount.toLocaleString()}` : "No matches"}</span>
    <div>
      <button class="ep-button ep-button-secondary" type="button" data-action="people-page" data-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>Previous</button>
      <span>Page ${data.page} of ${pages}</span>
      <button class="ep-button ep-button-secondary" type="button" data-action="people-page" data-page="${data.page + 1}" ${data.page >= pages ? "disabled" : ""}>Next</button>
    </div>
  </div>`;
  const messageTarget = messageTargetId ? data.people.find((person) => String(person.id) === String(messageTargetId)) : null;
  const filtered = filters.q || filters.status !== "all" || filters.source !== "all";

  return `<div class="ep-portal ep-people">
    <div class="ep-people-head">
      <p>${icon("shield")}<span>${scopeNote} · accounts are active as soon as the email is verified; no approval step.</span></p>
      ${downloadButton("people", { id: route, label: "Export list", disabled: !data.matchCount })}
    </div>
    <div class="ep-grid ep-stats">${stats}</div>
    <form class="ep-card ep-people-toolbar" data-form="people-filter" data-route="${escapeHtml(route)}" role="search">
      <label class="ep-field ep-people-search"><span>Search</span><input type="search" name="q" value="${escapeHtml(filters.q)}" maxlength="100" placeholder="${config.role === "teacher" || config.role === "tutor" ? "Name, email or subject" : "Name or email"}"></label>
      <label class="ep-field"><span>Status</span><select name="status" data-people-filter>${option("all", "All", filters.status)}${option("active", "Active", filters.status)}${option("suspended", "Suspended", filters.status)}</select></label>
      <label class="ep-field"><span>How they joined</span><select name="source" data-people-filter>${option("all", "All sources", filters.source)}${Object.entries(sourceLabels).map(([value, label]) => option(value, label, filters.source)).join("")}</select></label>
      <label class="ep-field"><span>Sort by</span><select name="sort" data-people-filter>${option("newest", "Newest first", filters.sort)}${option("oldest", "Oldest first", filters.sort)}${option("name", "Name A–Z", filters.sort)}${option("last_sign_in", "Recent sign-in", filters.sort)}</select></label>
      <div class="ep-people-toolbar-actions">
        <button class="ep-button ep-button-primary" type="submit">${icon("search")}Search</button>
        ${filtered ? '<button class="ep-button ep-button-secondary" type="button" data-action="people-reset">Clear</button>' : ""}
      </div>
    </form>
    ${renderMessageForm(messageTarget)}
    <section class="ep-card ep-panel-body">
      ${rows ? `<div class="ep-table-wrap"><table class="ep-table ep-people-table">
        <thead><tr><th>${escapeHtml(config.title.slice(0, -1))}</th>${roleHeadings(config.role)}<th>How they joined</th><th>Joined</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${rows}</tbody></table></div>${pager}`
        : `<div class="ep-people-empty">${icon(config.iconName)}<h3>${filtered ? `No ${config.title.toLowerCase()} match these filters` : `No ${config.title.toLowerCase()} yet`}</h3><p>${filtered ? "Try a different search or clear the filters." : `${config.title} appear here as soon as they sign up or are added.`}</p></div>`}
    </section>
  </div>`;
}
