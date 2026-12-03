const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createSuperAdmin,
  isValidAdminPassword,
  normalizeAdminEmail,
  normalizeAdminName,
} = require("../admin-bootstrap");

function makePool({ hasAdmin = false } = {}) {
  const statements = [];
  const user = { id: 42, name: "Site Admin", email: "admin@example.com", role: "system", tenant_id: 7 };
  return {
    statements,
    user,
    async connect() {
      return {
        async query(sql, params = []) {
          statements.push({ sql, params });
          if (sql.includes("SELECT id,name FROM tenants")) {
            return { rowCount: 1, rows: [{ id: 7, name: "Test School" }] };
          }
          if (sql.includes("SELECT 1 FROM users WHERE role='system'")) {
            return { rowCount: hasAdmin ? 1 : 0, rows: hasAdmin ? [{}] : [] };
          }
          if (sql.includes("INSERT INTO users")) return { rowCount: 1, rows: [user] };
          return { rowCount: 1, rows: [] };
        },
        release() {},
      };
    },
  };
}

test("admin bootstrap input validation normalizes name and email and enforces password length", () => {
  assert.equal(normalizeAdminName("  School Admin  "), "School Admin");
  assert.equal(normalizeAdminName(" ".repeat(101)), null);
  assert.equal(normalizeAdminEmail(" Admin@Example.com "), "admin@example.com");
  assert.equal(normalizeAdminEmail("not-an-email"), null);
  assert.equal(isValidAdminPassword("long-enough-password"), true);
  assert.equal(isValidAdminPassword("short"), false);
  assert.equal(isValidAdminPassword("😀".repeat(11)), false);
  assert.equal(isValidAdminPassword("😀".repeat(12)), true);
  assert.equal(isValidAdminPassword("😀".repeat(19)), false);
  assert.equal(isValidAdminPassword("x".repeat(73)), false);
});

test("admin bootstrap creates the global Super Admin, membership, and audit record transactionally", async () => {
  const pool = makePool();
  const admin = await createSuperAdmin(pool, {
    name: "Site Admin",
    email: "admin@example.com",
    password: "long-enough-password",
    tenant: { create: false, id: 7, name: "Test School" },
  });
  const sql = pool.statements.map((entry) => entry.sql);
  assert.equal(admin.id, 42);
  assert.equal(admin.role, "system");
  assert.ok(sql[0].includes("BEGIN"));
  assert.ok(sql.some((statement) => statement.includes("pg_advisory_xact_lock")));
  assert.ok(sql.some((statement) => statement.includes("'system'")));
  assert.ok(sql.some((statement) => statement.includes("INSERT INTO tenant_memberships")));
  assert.ok(sql.some((statement) => statement.includes("INSERT INTO audit_events")));
  assert.ok(sql.some((statement) => statement.includes("COMMIT")));
  assert.notEqual(pool.statements.find((entry) => entry.sql.includes("INSERT INTO users")).params[2], "long-enough-password");
});

test("admin bootstrap rejects a second Super Admin and rolls back", async () => {
  const pool = makePool({ hasAdmin: true });
  await assert.rejects(
    createSuperAdmin(pool, {
      name: "Site Admin",
      email: "admin@example.com",
      password: "long-enough-password",
      tenant: { create: false, id: 7, name: "Test School" },
    }),
    /Super Admin already exists/,
  );
  assert.ok(pool.statements.some((entry) => entry.sql.includes("ROLLBACK")));
  assert.equal(pool.statements.some((entry) => entry.sql.includes("INSERT INTO users")), false);
});
