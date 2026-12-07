const crypto = require("node:crypto");
const express = require("express");

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function normalizeText(value, maxLength, field, required = false) {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null)) return "";
    throw Object.assign(new Error(`${field} must be text.`), { status: 400 });
  }
  const text = value.trim();
  if ((required && !text) || text.length > maxLength) {
    throw Object.assign(new Error(`${field} must be ${required ? "non-empty and " : ""}at most ${maxLength} characters.`), { status: 400 });
  }
  return text;
}

function normalizeDateTime(value, field) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) {
    throw Object.assign(new Error(`${field} must be a valid date and time.`), { status: 400 });
  }
  return date;
}

function normalizeTimezone(value) {
  const timezone = normalizeText(value || "UTC", 80, "Time zone", true);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
  } catch {
    throw Object.assign(new Error("Choose a valid IANA time zone."), { status: 400 });
  }
  return timezone;
}

function normalizeLearnerIds(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50
      || value.some((id) => typeof id !== "string" || !uuidPattern.test(id))) {
    throw Object.assign(new Error("Select at least one valid learner."), { status: 400 });
  }
  return [...new Set(value)];
}

function createHomeSchoolSuperAdminRouter({ pool, googleCalendar, broadcast, requireSuperAdmin }) {
  const router = express.Router();
  router.use(requireSuperAdmin);

  async function currentHomeSchoolAdmin(user) {
    const email = String(user.email || "").trim().toLowerCase();
    const name = String(user.name || user.email || "EduPilot Super Admin").trim().slice(0, 120);
    if (!email || email.length > 320) {
      throw Object.assign(new Error("The signed-in Super Admin account needs a valid email address."), { status: 409 });
    }
    const existing = await pool.query(
      "SELECT id FROM homeschool_admins WHERE lower(email)=$1 LIMIT 1",
      [email],
    );
    if (existing.rowCount) return existing.rows[0].id;

    const created = await pool.query(
      `INSERT INTO homeschool_admins(id,email,display_name,password_hash)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO UPDATE SET display_name=EXCLUDED.display_name
       RETURNING id`,
      [crypto.randomUUID(), email, name, `disabled:${crypto.randomBytes(32).toString("hex")}`],
    );
    return created.rows[0].id;
  }

  async function recordAudit(adminId, action, targetType, targetId, details = {}) {
    await pool.query(
      `INSERT INTO homeschool_audit_events(admin_id,action,target_type,target_id,details)
       VALUES ($1,$2,$3,$4,$5)`,
      [adminId, action, targetType, String(targetId), details],
    );
  }

  function notify(event) {
    broadcast({ ...event, systemAdminsOnly: true });
  }

  async function assertActiveLearners(client, learnerIds) {
    const result = await client.query(
      "SELECT id FROM homeschool_learners WHERE id=ANY($1::uuid[]) AND active=TRUE",
      [learnerIds],
    );
    if (result.rowCount !== learnerIds.length) {
      throw Object.assign(new Error("One or more selected learners are inactive or no longer exist."), { status: 409 });
    }
  }

  async function updateEventLearners(client, eventId, learnerIds) {
    await assertActiveLearners(client, learnerIds);
    const current = await client.query(
      `SELECT el.learner_id,
         EXISTS(SELECT 1 FROM homeschool_attendance a WHERE a.event_id=el.event_id AND a.learner_id=el.learner_id) AS has_attendance
       FROM homeschool_event_learners el WHERE el.event_id=$1`,
      [eventId],
    );
    const next = new Set(learnerIds);
    if (current.rows.some((row) => row.has_attendance && !next.has(row.learner_id))) {
      throw Object.assign(new Error("A learner with recorded attendance cannot be removed from this event."), { status: 409 });
    }
    await client.query(
      "DELETE FROM homeschool_event_learners WHERE event_id=$1 AND NOT (learner_id=ANY($2::uuid[]))",
      [eventId, learnerIds],
    );
    await client.query(
      `INSERT INTO homeschool_event_learners(event_id,learner_id)
       SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [eventId, learnerIds],
    );
  }

  async function getCalendarEvents(from, to) {
    const result = await pool.query(
      `SELECT e.*,
         COALESCE(jsonb_agg(jsonb_build_object(
           'id',l.id,'name',l.display_name,'grade',l.grade,
           'attendance',a.status,'attendanceNote',a.note,'attendanceUpdatedAt',a.updated_at
         ) ORDER BY l.display_name) FILTER (WHERE l.id IS NOT NULL),'[]'::jsonb) AS learners
       FROM homeschool_calendar_events e
       LEFT JOIN homeschool_event_learners el ON el.event_id=e.id
       LEFT JOIN homeschool_learners l ON l.id=el.learner_id
       LEFT JOIN homeschool_attendance a ON a.event_id=e.id AND a.learner_id=l.id
       WHERE e.deleted_at IS NULL AND e.starts_at<$2 AND e.ends_at>$1
       GROUP BY e.id ORDER BY e.starts_at`,
      [from, to],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      location: row.location,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      timezone: row.timezone,
      syncStatus: row.sync_status,
      syncError: row.sync_error || "",
      source: row.source,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      hasConflict: row.sync_status === "conflict",
      googleConflict: row.google_conflict_payload ? {
        title: row.google_conflict_payload.summary || "Untitled event",
        startsAt: row.google_conflict_payload.start?.dateTime || row.google_conflict_payload.start?.date || "",
        updatedAt: row.google_conflict_payload.updated || "",
      } : null,
      learners: row.learners,
    }));
  }

  async function getCalendarEvent(id) {
    const result = await getCalendarEvents(
      new Date(0),
      new Date("9999-12-31T23:59:59.999Z"),
    );
    return result.find((event) => event.id === id) || null;
  }

  function parseCalendarRange(req) {
    const from = req.query.from
      ? normalizeDateTime(req.query.from, "Range start")
      : new Date(Date.now() - 30 * 86400000);
    const to = req.query.to
      ? normalizeDateTime(req.query.to, "Range end")
      : new Date(Date.now() + 180 * 86400000);
    if (to <= from || to.getTime() - from.getTime() > 730 * 86400000) {
      throw Object.assign(new Error("Choose a calendar range no longer than two years."), { status: 400 });
    }
    return { from, to };
  }

  async function saveCalendarEvent(req, isUpdate) {
    const title = normalizeText(req.body.title, 180, "Title", true);
    const description = normalizeText(req.body.description, 2000, "Description");
    const location = normalizeText(req.body.location, 240, "Location");
    const startsAt = normalizeDateTime(req.body.startsAt, "Start time");
    const endsAt = normalizeDateTime(req.body.endsAt, "End time");
    const timezone = normalizeTimezone(req.body.timezone);
    const learnerIds = normalizeLearnerIds(req.body.learnerIds);
    if (endsAt <= startsAt) {
      throw Object.assign(new Error("End time must be after start time."), { status: 400 });
    }
    const eventId = isUpdate ? req.params.eventId : crypto.randomUUID();
    if (!uuidPattern.test(eventId)) throw Object.assign(new Error("Invalid calendar event ID."), { status: 400 });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (isUpdate) {
        const current = await client.query(
          "SELECT id,updated_at FROM homeschool_calendar_events WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",
          [eventId],
        );
        if (!current.rowCount) throw Object.assign(new Error("Calendar event not found."), { status: 404 });
        if (!req.body.expectedUpdatedAt
            || new Date(req.body.expectedUpdatedAt).getTime() !== new Date(current.rows[0].updated_at).getTime()) {
          throw Object.assign(new Error("This event changed in another session. Reload it before saving."), { status: 409 });
        }
        await client.query(
          `UPDATE homeschool_calendar_events SET title=$2,description=$3,location=$4,
           starts_at=$5,ends_at=$6,timezone=$7,updated_at=NOW(),
           sync_status=CASE WHEN sync_status='conflict' THEN 'conflict' ELSE 'pending' END,
           sync_error=NULL WHERE id=$1`,
          [eventId, title, description, location, startsAt, endsAt, timezone],
        );
        await updateEventLearners(client, eventId, learnerIds);
      } else {
        await assertActiveLearners(client, learnerIds);
        await client.query(
          `INSERT INTO homeschool_calendar_events
             (id,title,description,location,starts_at,ends_at,timezone,sync_status,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8)`,
          [eventId, title, description, location, startsAt, endsAt, timezone, req.homeSchoolAdminId],
        );
        await updateEventLearners(client, eventId, learnerIds);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await recordAudit(req.homeSchoolAdminId, isUpdate ? "calendar.event.updated" : "calendar.event.created", "calendar_event", eventId);
    await googleCalendar.pushEvent(eventId);
    notify({ type: "calendar-updated", eventId, reason: isUpdate ? "local-event-updated" : "local-event-created" });
    return getCalendarEvent(eventId);
  }

  router.use(asyncRoute(async (req, res, next) => {
    const schema = await pool.query("SELECT to_regclass('homeschool_learners') AS table_name");
    if (!schema.rows[0].table_name) {
      return res.status(503).json({ error: "Home School database is not initialized. Run npm run homeschool:init-db." });
    }
    req.homeSchoolAdminId = await currentHomeSchoolAdmin(req.user);
    return next();
  }));

  router.get("/status", asyncRoute(async (req, res) => {
    res.json({ database: "connected", google: await googleCalendar.status() });
  }));

  router.get("/learners", asyncRoute(async (req, res) => {
    const result = await pool.query(
      `SELECT id,display_name AS "displayName",grade,active,created_at AS "createdAt"
       FROM homeschool_learners ORDER BY active DESC,display_name`,
    );
    res.json({ learners: result.rows });
  }));

  router.post("/learners", asyncRoute(async (req, res) => {
    const displayName = normalizeText(req.body.displayName, 120, "Learner name", true);
    const grade = normalizeText(req.body.grade, 80, "Grade");
    const result = await pool.query(
      `INSERT INTO homeschool_learners(id,display_name,grade)
       VALUES ($1,$2,$3) RETURNING id,display_name AS "displayName",grade,active,created_at AS "createdAt"`,
      [crypto.randomUUID(), displayName, grade],
    );
    await recordAudit(req.homeSchoolAdminId, "learner.created", "learner", result.rows[0].id);
    notify({ type: "learners-updated", learnerId: result.rows[0].id });
    res.status(201).json({ learner: result.rows[0] });
  }));

  router.patch("/learners/:learnerId", asyncRoute(async (req, res) => {
    if (!uuidPattern.test(req.params.learnerId)) return res.status(400).json({ error: "Invalid learner ID." });
    if (typeof req.body.active !== "boolean") return res.status(400).json({ error: "Choose whether the learner is active." });
    const result = await pool.query(
      `UPDATE homeschool_learners SET active=$2,updated_at=NOW()
       WHERE id=$1 RETURNING id,display_name AS "displayName",grade,active`,
      [req.params.learnerId, req.body.active],
    );
    if (!result.rowCount) return res.status(404).json({ error: "Learner not found." });
    await recordAudit(req.homeSchoolAdminId, req.body.active ? "learner.activated" : "learner.deactivated", "learner", req.params.learnerId);
    notify({ type: "learners-updated", learnerId: req.params.learnerId });
    res.json({ learner: result.rows[0] });
  }));

  router.get("/calendar", asyncRoute(async (req, res) => {
    const { from, to } = parseCalendarRange(req);
    res.json({ events: await getCalendarEvents(from, to) });
  }));

  router.post("/calendar", asyncRoute(async (req, res) => {
    const event = await saveCalendarEvent(req, false);
    res.status(201).json({ event, google: await googleCalendar.status() });
  }));

  router.put("/calendar/:eventId", asyncRoute(async (req, res) => {
    const event = await saveCalendarEvent(req, true);
    res.json({ event, google: await googleCalendar.status() });
  }));

  router.delete("/calendar/:eventId", asyncRoute(async (req, res) => {
    const { eventId } = req.params;
    if (!uuidPattern.test(eventId)) return res.status(400).json({ error: "Invalid calendar event ID." });
    const updated = await pool.query(
      `UPDATE homeschool_calendar_events SET deleted_at=NOW(),updated_at=NOW(),
         sync_status=CASE WHEN sync_status='conflict' THEN 'conflict' ELSE 'pending' END,
         sync_error=NULL
       WHERE id=$1 AND deleted_at IS NULL RETURNING id`,
      [eventId],
    );
    if (!updated.rowCount) return res.status(404).json({ error: "Calendar event not found." });
    await recordAudit(req.homeSchoolAdminId, "calendar.event.deleted", "calendar_event", eventId);
    await googleCalendar.pushEvent(eventId);
    notify({ type: "calendar-updated", eventId, reason: "local-event-deleted" });
    res.json({ deleted: true, google: await googleCalendar.status() });
  }));

  router.put("/calendar/:eventId/attendance/:learnerId", asyncRoute(async (req, res) => {
    const { eventId, learnerId } = req.params;
    if (!uuidPattern.test(eventId) || !uuidPattern.test(learnerId)) {
      return res.status(400).json({ error: "Invalid event or learner ID." });
    }
    const status = String(req.body.status || "");
    const note = normalizeText(req.body.note, 500, "Attendance note");
    if (!["present", "absent", "excused", "unmarked"].includes(status)) {
      return res.status(400).json({ error: "Attendance must be Present, Absent, Excused, or Unmarked." });
    }
    const assigned = await pool.query(
      `SELECT 1 FROM homeschool_calendar_events e
       JOIN homeschool_event_learners el ON el.event_id=e.id AND el.learner_id=$2
       WHERE e.id=$1 AND e.deleted_at IS NULL`,
      [eventId, learnerId],
    );
    if (!assigned.rowCount) return res.status(404).json({ error: "This learner is not assigned to the active calendar event." });
    let attendance = null;
    if (status === "unmarked") {
      await pool.query("DELETE FROM homeschool_attendance WHERE event_id=$1 AND learner_id=$2", [eventId, learnerId]);
    } else {
      const result = await pool.query(
        `INSERT INTO homeschool_attendance(event_id,learner_id,status,note,marked_by)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (event_id,learner_id) DO UPDATE SET
           status=EXCLUDED.status,note=EXCLUDED.note,marked_by=EXCLUDED.marked_by,
           marked_at=NOW(),updated_at=NOW()
         RETURNING event_id AS "eventId",learner_id AS "learnerId",status,note,
           marked_by AS "markedBy",marked_at AS "markedAt",updated_at AS "updatedAt"`,
        [eventId, learnerId, status, note, req.homeSchoolAdminId],
      );
      attendance = result.rows[0];
    }
    await recordAudit(req.homeSchoolAdminId, "attendance.updated", "calendar_event", eventId, { learnerId, status });
    notify({ type: "attendance-updated", eventId, learnerId, status });
    res.json({ attendance });
  }));

  router.get("/google/status", asyncRoute(async (req, res) => {
    res.json(await googleCalendar.status());
  }));

  router.get("/google/connect", asyncRoute(async (req, res) => {
    const status = await googleCalendar.status();
    if (!status.configured) return res.redirect(303, "/?homeschool_google=not-configured#homeschool-admin");
    res.redirect(303, await googleCalendar.authorizationUrl(req.homeSchoolAdminId));
  }));

  router.get("/google/callback", asyncRoute(async (req, res) => {
    if (req.query.error) return res.redirect(303, "/?homeschool_google=cancelled#homeschool-admin");
    try {
      await googleCalendar.completeAuthorization(req.query.code, req.query.state);
      return res.redirect(303, "/?homeschool_google=connected#homeschool-admin");
    } catch (error) {
      console.error("Google Calendar authorization failed:", error.message);
      return res.redirect(303, "/?homeschool_google=error#homeschool-admin");
    }
  }));

  router.post("/google/sync", asyncRoute(async (req, res) => {
    try {
      res.json({ google: await googleCalendar.syncNow() });
    } catch (error) {
      res.status(502).json({ error: error.message, google: await googleCalendar.status() });
    }
  }));

  router.post("/google/disconnect", asyncRoute(async (req, res) => {
    await googleCalendar.disconnect();
    await recordAudit(req.homeSchoolAdminId, "google_calendar.disconnected", "google_calendar", "primary");
    res.json({ google: await googleCalendar.status() });
  }));

  router.post("/calendar/:eventId/resolve-conflict", asyncRoute(async (req, res) => {
    const { eventId } = req.params;
    if (!uuidPattern.test(eventId)) return res.status(400).json({ error: "Invalid calendar event ID." });
    await googleCalendar.resolveConflict(eventId, String(req.body.keep || ""), req.homeSchoolAdminId);
    notify({ type: "calendar-updated", eventId, reason: "conflict-resolved" });
    res.json({ event: await getCalendarEvent(eventId) });
  }));

  router.get("/audit", asyncRoute(async (req, res) => {
    const result = await pool.query(
      `SELECT e.id,e.action,e.target_type AS "targetType",e.target_id AS "targetId",
         e.details,e.created_at AS "createdAt",a.display_name AS "adminName"
       FROM homeschool_audit_events e
       LEFT JOIN homeschool_admins a ON a.id=e.admin_id
       ORDER BY e.created_at DESC LIMIT 100`,
    );
    res.json({ events: result.rows });
  }));

  return router;
}

module.exports = { createHomeSchoolSuperAdminRouter };
