require("dotenv").config({ path: require("node:path").resolve(__dirname, "..", ".env") });
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { WebSocket, WebSocketServer } = require("ws");
const { createPool, initializeSchema } = require("./database");
const { GoogleCalendarSync } = require("./google-calendar");

const port = Number(process.env.HOMESCHOOL_PORT || 3010);
const host = String(process.env.HOMESCHOOL_HOST || "127.0.0.1");
const isProduction = process.env.NODE_ENV === "production";
const sessionCookie = "homeschool_session";
const sessionDurationMs = 12 * 60 * 60 * 1000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("HOMESCHOOL_PORT must be between 1 and 65535.");
}
if (isProduction && !String(process.env.HOMESCHOOL_PUBLIC_ORIGIN || "").startsWith("https://")) {
  throw new Error("Production requires HOMESCHOOL_PUBLIC_ORIGIN to use HTTPS.");
}

const pool = createPool();
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024, perMessageDeflate: false });
const clients = new Set();
const googleCalendar = new GoogleCalendarSync(pool, broadcast);
const publicDirectory = path.join(__dirname, "public");

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'", "ws:", "wss:"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
    },
  },
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
}));
app.use(express.json({ limit: "100kb" }));
app.use((req, res, next) => {
  if (!req.body) req.body = {};
  next();
});
app.use("/assets", express.static(publicDirectory, { fallthrough: false, maxAge: isProduction ? "1h" : 0 }));

function safeEqual(left, right) {
  const first = Buffer.from(String(left));
  const second = Buffer.from(String(right));
  return first.length === second.length && crypto.timingSafeEqual(first, second);
}

function getCookie(req, name) {
  const item = String(req.headers.cookie || "").split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}

function sessionCookieHeader(token, maxAge) {
  return [
    `${sessionCookie}=${token ? encodeURIComponent(token) : ""}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    ...(isProduction || process.env.HOMESCHOOL_COOKIE_SECURE === "true" ? ["Secure"] : []),
    `Max-Age=${Math.max(0, Math.floor(maxAge / 1000))}`,
  ].join("; ");
}

async function authenticate(req, res, next) {
  const token = getCookie(req, sessionCookie);
  if (!token || token.length > 200) return res.status(401).json({ error: "Sign in to the Home School admin service." });
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  try {
    const result = await pool.query(
      `SELECT a.id,a.email,a.display_name,s.expires_at
       FROM homeschool_sessions s
       JOIN homeschool_admins a ON a.id=s.admin_id
       WHERE s.token_hash=$1 AND s.expires_at>NOW()`,
      [tokenHash],
    );
    if (!result.rowCount) {
      res.setHeader("Set-Cookie", sessionCookieHeader("", 0));
      return res.status(401).json({ error: "Your Home School admin session expired. Sign in again." });
    }
    req.admin = {
      id: result.rows[0].id,
      email: result.rows[0].email,
      displayName: result.rows[0].display_name,
    };
    req.sessionTokenHash = tokenHash;
    return next();
  } catch (error) {
    return next(error);
  }
}

function checkOrigin(req, res, next) {
  const origin = req.get("Origin");
  if (!origin) return next();
  const expected = String(process.env.HOMESCHOOL_PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
  if (!safeEqual(origin.replace(/\/+$/, ""), expected)) {
    return res.status(403).json({ error: "This request came from an untrusted site." });
  }
  return next();
}

app.use("/api", (req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return checkOrigin(req, res, next);
  return next();
});

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function broadcast(message) {
  const payload = JSON.stringify(message);
  for (const socket of clients) {
    if (socket.readyState === WebSocket.OPEN) socket.send(payload);
  }
}

async function audit(adminId, action, targetType, targetId, details = {}) {
  await pool.query(
    `INSERT INTO homeschool_audit_events(admin_id,action,target_type,target_id,details)
     VALUES ($1,$2,$3,$4,$5)`,
    [adminId, action, targetType, String(targetId), details],
  );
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

async function assertActiveLearners(client, learnerIds) {
  const result = await client.query(
    "SELECT id FROM homeschool_learners WHERE id=ANY($1::uuid[]) AND active=TRUE",
    [learnerIds],
  );
  if (result.rowCount !== learnerIds.length) {
    throw Object.assign(new Error("One or more selected learners are inactive or no longer exist."), { status: 409 });
  }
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
  const from = req.query.from ? normalizeDateTime(req.query.from, "Range start") : new Date(Date.now() - 30 * 86400000);
  const to = req.query.to ? normalizeDateTime(req.query.to, "Range end") : new Date(Date.now() + 180 * 86400000);
  if (to <= from || to.getTime() - from.getTime() > 730 * 86400000) {
    throw Object.assign(new Error("Choose a calendar range no longer than two years."), { status: 400 });
  }
  return { from, to };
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
  for (const row of current.rows) {
    if (row.has_attendance && !next.has(row.learner_id)) {
      throw Object.assign(new Error("A learner with recorded attendance cannot be removed from this event."), { status: 409 });
    }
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
      if (!req.body.expectedUpdatedAt || new Date(req.body.expectedUpdatedAt).getTime() !== new Date(current.rows[0].updated_at).getTime()) {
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
        [eventId, title, description, location, startsAt, endsAt, timezone, req.admin.id],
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
  await audit(req.admin.id, isUpdate ? "calendar.event.updated" : "calendar.event.created", "calendar_event", eventId);
  await googleCalendar.pushEvent(eventId);
  broadcast({ type: "calendar-updated", eventId, reason: isUpdate ? "local-event-updated" : "local-event-created" });
  return getCalendarEvent(eventId);
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Wait 15 minutes and try again." },
});

app.get("/", (req, res) => res.sendFile(path.join(publicDirectory, "index.html")));
app.get("/health", (req, res) => res.json({ status: "ok", service: "homeschool" }));
app.get("/api/session", authenticate, (req, res) => res.json({ admin: req.admin }));

app.post("/api/auth/login", loginLimiter, asyncRoute(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!email || email.length > 320 || !password || password.length > 200) {
    return res.status(400).json({ error: "Enter a valid email address and password." });
  }
  const result = await pool.query(
    "SELECT id,email,display_name,password_hash FROM homeschool_admins WHERE email=$1",
    [email],
  );
  const admin = result.rows[0];
  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await pool.query("DELETE FROM homeschool_sessions WHERE expires_at<=NOW()");
  const expiresAt = new Date(Date.now() + sessionDurationMs);
  await pool.query(
    "INSERT INTO homeschool_sessions(token_hash,admin_id,expires_at) VALUES ($1,$2,$3)",
    [tokenHash, admin.id, expiresAt],
  );
  res.setHeader("Set-Cookie", sessionCookieHeader(token, sessionDurationMs));
  res.json({ admin: { id: admin.id, email: admin.email, displayName: admin.display_name } });
}));

app.post("/api/auth/logout", authenticate, asyncRoute(async (req, res) => {
  await pool.query("DELETE FROM homeschool_sessions WHERE token_hash=$1", [req.sessionTokenHash]);
  res.setHeader("Set-Cookie", sessionCookieHeader("", 0));
  res.json({ signedOut: true });
}));

app.get("/api/learners", authenticate, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT id,display_name AS "displayName",grade,active,created_at AS "createdAt"
     FROM homeschool_learners ORDER BY active DESC,display_name`,
  );
  res.json({ learners: result.rows });
}));

app.post("/api/learners", authenticate, asyncRoute(async (req, res) => {
  const displayName = normalizeText(req.body.displayName, 120, "Learner name", true);
  const grade = normalizeText(req.body.grade, 80, "Grade");
  const result = await pool.query(
    `INSERT INTO homeschool_learners(id,display_name,grade)
     VALUES ($1,$2,$3) RETURNING id,display_name AS "displayName",grade,active,created_at AS "createdAt"`,
    [crypto.randomUUID(), displayName, grade],
  );
  await audit(req.admin.id, "learner.created", "learner", result.rows[0].id);
  broadcast({ type: "learners-updated", learnerId: result.rows[0].id });
  res.status(201).json({ learner: result.rows[0] });
}));

app.patch("/api/learners/:learnerId", authenticate, asyncRoute(async (req, res) => {
  if (!uuidPattern.test(req.params.learnerId)) return res.status(400).json({ error: "Invalid learner ID." });
  if (typeof req.body.active !== "boolean") return res.status(400).json({ error: "Choose whether the learner is active." });
  const result = await pool.query(
    `UPDATE homeschool_learners SET active=$2,updated_at=NOW()
     WHERE id=$1 RETURNING id,display_name AS "displayName",grade,active`,
    [req.params.learnerId, req.body.active],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Learner not found." });
  await audit(req.admin.id, req.body.active ? "learner.activated" : "learner.deactivated", "learner", req.params.learnerId);
  broadcast({ type: "learners-updated", learnerId: req.params.learnerId });
  res.json({ learner: result.rows[0] });
}));

app.get("/api/calendar", authenticate, asyncRoute(async (req, res) => {
  const { from, to } = parseCalendarRange(req);
  res.json({ events: await getCalendarEvents(from, to) });
}));

app.post("/api/calendar", authenticate, asyncRoute(async (req, res) => {
  const event = await saveCalendarEvent(req, false);
  res.status(201).json({ event, google: await googleCalendar.status() });
}));

app.put("/api/calendar/:eventId", authenticate, asyncRoute(async (req, res) => {
  const event = await saveCalendarEvent(req, true);
  res.json({ event, google: await googleCalendar.status() });
}));

app.delete("/api/calendar/:eventId", authenticate, asyncRoute(async (req, res) => {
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
  await audit(req.admin.id, "calendar.event.deleted", "calendar_event", eventId);
  await googleCalendar.pushEvent(eventId);
  broadcast({ type: "calendar-updated", eventId, reason: "local-event-deleted" });
  res.json({ deleted: true, google: await googleCalendar.status() });
}));

app.put("/api/calendar/:eventId/attendance/:learnerId", authenticate, asyncRoute(async (req, res) => {
  const { eventId, learnerId } = req.params;
  if (!uuidPattern.test(eventId) || !uuidPattern.test(learnerId)) {
    return res.status(400).json({ error: "Invalid event or learner ID." });
  }
  const status = String(req.body.status || "");
  const note = normalizeText(req.body.note, 500, "Attendance note");
  if (status !== "present" && status !== "absent" && status !== "excused" && status !== "unmarked") {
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
      [eventId, learnerId, status, note, req.admin.id],
    );
    attendance = result.rows[0];
  }
  await audit(req.admin.id, "attendance.updated", "calendar_event", eventId, { learnerId, status });
  broadcast({ type: "attendance-updated", eventId, learnerId, status });
  res.json({ attendance });
}));

app.get("/api/google/status", authenticate, asyncRoute(async (req, res) => {
  res.json(await googleCalendar.status());
}));

app.get("/api/google/connect", authenticate, asyncRoute(async (req, res) => {
  const status = await googleCalendar.status();
  if (!status.configured) return res.redirect(303, "/?google=not-configured");
  res.redirect(303, await googleCalendar.authorizationUrl(req.admin.id));
}));

app.get("/api/google/callback", asyncRoute(async (req, res) => {
  if (req.query.error) return res.redirect(303, "/?google=cancelled");
  try {
    await googleCalendar.completeAuthorization(req.query.code, req.query.state);
    res.redirect(303, "/?google=connected");
  } catch (error) {
    console.error("Google Calendar authorization failed:", error.message);
    res.redirect(303, "/?google=error");
  }
}));

app.post("/api/google/sync", authenticate, asyncRoute(async (req, res) => {
  try {
    res.json({ google: await googleCalendar.syncNow() });
  } catch (error) {
    res.status(502).json({ error: error.message, google: await googleCalendar.status() });
  }
}));

app.post("/api/google/disconnect", authenticate, asyncRoute(async (req, res) => {
  await googleCalendar.disconnect();
  await audit(req.admin.id, "google_calendar.disconnected", "google_calendar", "primary");
  res.json({ google: await googleCalendar.status() });
}));

app.post("/api/calendar/:eventId/resolve-conflict", authenticate, asyncRoute(async (req, res) => {
  const { eventId } = req.params;
  if (!uuidPattern.test(eventId)) return res.status(400).json({ error: "Invalid calendar event ID." });
  await googleCalendar.resolveConflict(eventId, String(req.body.keep || ""), req.admin.id);
  broadcast({ type: "calendar-updated", eventId, reason: "conflict-resolved" });
  res.json({ event: await getCalendarEvent(eventId) });
}));

app.get("/api/audit", authenticate, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT e.id,e.action,e.target_type AS "targetType",e.target_id AS "targetId",
       e.details,e.created_at AS "createdAt",a.display_name AS "adminName"
     FROM homeschool_audit_events e
     LEFT JOIN homeschool_admins a ON a.id=e.admin_id
     ORDER BY e.created_at DESC LIMIT 100`,
  );
  res.json({ events: result.rows });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "Home School API endpoint not found." }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
  if (status >= 500) console.error("Home School request failed:", error.message);
  res.status(status).json({ error: status === 500 ? "The Home School service could not complete this request." : error.message });
});

function getWebSocketToken(request) {
  const cookie = String(request.headers.cookie || "").split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`));
  return cookie ? decodeURIComponent(cookie.slice(sessionCookie.length + 1)) : "";
}

wss.on("connection", (socket, request) => {
  const token = getWebSocketToken(request);
  if (!token || token.length > 200) {
    socket.close(1008, "Sign in required.");
    return;
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  pool.query(
    `SELECT 1 FROM homeschool_sessions
     WHERE token_hash=$1 AND expires_at>NOW()`,
    [tokenHash],
  ).then((result) => {
    if (!result.rowCount || socket.readyState !== WebSocket.OPEN) {
      socket.close(1008, "Sign in required.");
      return;
    }
    clients.add(socket);
    socket.send(JSON.stringify({ type: "connected" }));
    socket.on("close", () => clients.delete(socket));
    socket.on("error", () => clients.delete(socket));
  }).catch((error) => {
    console.error("Home School WebSocket authentication failed:", error.message);
    socket.close(1011, "Unable to authenticate.");
  });
});

async function start() {
  if (process.argv.includes("--init-db")) {
    await initializeSchema(pool);
    console.log("Standalone Home School database schema initialized.");
    await pool.end();
    return;
  }
  if (!fs.existsSync(path.join(publicDirectory, "index.html"))) {
    throw new Error("Home School browser files are missing.");
  }
  const schema = await pool.query("SELECT to_regclass('homeschool_admins') AS table_name");
  if (!schema.rows[0].table_name) {
    throw new Error("Home School database is not initialized. Run npm run homeschool:init-db first.");
  }
  server.listen(port, host, () => {
    console.log(`Home School admin service listening at http://${host}:${port}`);
    googleCalendar.startPolling();
  });
}

async function shutdown() {
  await googleCalendar.stop();
  for (const socket of clients) socket.close(1001, "Service shutting down.");
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start().catch(async (error) => {
  console.error(error.message);
  await pool.end().catch(() => {});
  process.exitCode = 1;
});
