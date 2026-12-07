const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createHomeSchoolSuperAdminRouter } = require("../homeschool-service/super-admin-router");

const adminId = "00000000-0000-4000-8000-000000000001";

function createHarness({ schemaReady = true } = {}) {
  const pool = {
    async query(sql) {
      if (sql.includes("to_regclass")) {
        return { rows: [{ table_name: schemaReady ? "homeschool_learners" : null }] };
      }
      if (sql.includes("SELECT id FROM homeschool_admins")) {
        return { rowCount: 1, rows: [{ id: adminId }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    async connect() {
      throw new Error("A validation failure must not open a database transaction.");
    },
  };
  const googleCalendar = {
    async status() {
      return { configured: false, connected: false };
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = {
      role: req.get("x-test-role") || "system",
      is_demo: req.get("x-test-demo") === "true",
      email: "super-admin@example.test",
      name: "Test Super Admin",
    };
    next();
  });
  app.use("/api/homeschool-admin", createHomeSchoolSuperAdminRouter({
    pool,
    googleCalendar,
    broadcast() {},
    requireSuperAdmin(req, res, next) {
      if (req.user.role !== "system" || req.user.is_demo) return res.status(403).json({ error: "Super Admin required." });
      return next();
    },
  }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    return res.status(error.status || 500).json({ error: error.message });
  });
  const server = app.listen(0);
  return {
    server,
    url: new Promise((resolve) => server.once("listening", () => {
      resolve(`http://127.0.0.1:${server.address().port}`);
    })),
  };
}

test("Home School API denies non-Super-Admin and demo accounts", async (t) => {
  const harness = createHarness();
  t.after(() => new Promise((resolve) => harness.server.close(resolve)));
  const response = await fetch(`${await harness.url}/api/homeschool-admin/status`, {
    headers: { "x-test-role": "admin" },
  });
  assert.equal(response.status, 403);
  const demoResponse = await fetch(`${await harness.url}/api/homeschool-admin/status`, {
    headers: { "x-test-role": "system", "x-test-demo": "true" },
  });
  assert.equal(demoResponse.status, 403);
});

test("Super Admin can read Google status from the initialized Home School database", async (t) => {
  const harness = createHarness();
  t.after(() => new Promise((resolve) => harness.server.close(resolve)));
  const response = await fetch(`${await harness.url}/api/homeschool-admin/status`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    database: "connected",
    google: { configured: false, connected: false },
  });
});

test("Home School API reports an uninitialized schema and rejects invalid event times", async (t) => {
  const unavailable = createHarness({ schemaReady: false });
  t.after(() => new Promise((resolve) => unavailable.server.close(resolve)));
  const unavailableResponse = await fetch(`${await unavailable.url}/api/homeschool-admin/status`);
  assert.equal(unavailableResponse.status, 503);
  assert.match((await unavailableResponse.json()).error, /database is not initialized/i);

  const ready = createHarness();
  t.after(() => new Promise((resolve) => ready.server.close(resolve)));
  const response = await fetch(`${await ready.url}/api/homeschool-admin/calendar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Invalid event",
      startsAt: "2026-01-02T10:00:00Z",
      endsAt: "2026-01-02T09:00:00Z",
      timezone: "UTC",
      learnerIds: [adminId],
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /end time must be after start time/i);
});
