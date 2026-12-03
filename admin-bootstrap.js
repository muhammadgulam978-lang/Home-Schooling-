const path = require("node:path");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const readline = require("node:readline/promises");

function normalizeAdminName(value) {
  const name = String(value || "").trim();
  return name && name.length <= 100 ? name : null;
}

function normalizeAdminEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function isValidAdminPassword(value) {
  return typeof value === "string" && Array.from(value).length >= 12 && Buffer.byteLength(value, "utf8") <= 72;
}

function promptText(question) {
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  return terminal.question(question).finally(() => terminal.close());
}

function promptHidden(question) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(new Error("Run this command from an interactive SSH terminal so the password can be entered without echo."));
  }
  input.setEncoding("utf8");
  input.resume();
  input.setRawMode(true);
  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error) => {
      input.removeListener("data", onData);
      input.setRawMode(false);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          finish(new Error("Admin setup cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = Array.from(value).slice(0, -1).join("");
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    input.on("data", onData);
  });
}

async function chooseTenant(pool) {
  const result = await pool.query(
    `SELECT t.id,t.name,COUNT(u.id)::int AS user_count,
            COUNT(u.id) FILTER (WHERE u.role='admin')::int AS admin_count
     FROM tenants t LEFT JOIN users u ON u.tenant_id=t.id
     GROUP BY t.id,t.name ORDER BY t.id`,
  );
  console.log("\nAvailable organizations:");
  for (const tenant of result.rows) {
    console.log(`  ${tenant.id}: ${tenant.name} (${tenant.user_count} account(s), ${tenant.admin_count} admin(s))`);
  }
  const selection = (await promptText(
    "\nEnter the organization ID, or N to create a new organization: ",
  )).trim();
  if (/^n$/i.test(selection)) {
    const name = String(await promptText("New organization name: ")).trim();
    if (!name || name.length > 120) throw new Error("Organization name must contain 1 to 120 characters.");
    return { create: true, name };
  }
  if (!/^[1-9]\d*$/.test(selection)) throw new Error("Enter a listed organization ID or N.");
  const tenant = result.rows.find((row) => row.id === Number(selection));
  if (!tenant) throw new Error("That organization ID does not exist.");
  return { create: false, id: tenant.id, name: tenant.name };
}

async function createSuperAdmin(pool, { name, email, password, tenant }) {
  name = normalizeAdminName(name);
  email = normalizeAdminEmail(email);
  if (!name) throw new Error("Admin name must contain 1 to 100 characters.");
  if (!email) throw new Error("Enter a valid admin email address.");
  if (!isValidAdminPassword(password)) throw new Error("Admin password must contain at least 12 characters and no more than 72 UTF-8 bytes.");
  if (!tenant || (tenant.create
    ? !String(tenant.name || "").trim() || String(tenant.name).trim().length > 120
    : !Number.isInteger(tenant.id) || tenant.id < 1)) {
    throw new Error("A valid organization must be selected.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1948275051)");
    let tenantId = tenant.id;
    let tenantName = tenant.name;
    if (tenant.create) {
      tenantName = String(tenant.name).trim();
      const createdTenant = await client.query(
        "INSERT INTO tenants(name) VALUES ($1) RETURNING id,name",
        [tenantName],
      );
      tenantId = createdTenant.rows[0].id;
      tenantName = createdTenant.rows[0].name;
    } else {
      const lockedTenant = await client.query(
        "SELECT id,name FROM tenants WHERE id=$1 FOR UPDATE",
        [tenantId],
      );
      if (!lockedTenant.rowCount) throw new Error("The selected organization no longer exists.");
      tenantName = lockedTenant.rows[0].name;
    }

    const existingSuperAdmin = await client.query(
      "SELECT 1 FROM users WHERE role='system' LIMIT 1",
    );
    if (existingSuperAdmin.rowCount) {
      throw new Error("A Super Admin already exists. New admin accounts must be requested through Join as admin.");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await client.query(
      `INSERT INTO users(
         name,email,password_hash,role,is_demo,account_approval_status,
         educator_approval_status,tenant_id
       )
       VALUES ($1,$2,$3,'system',false,'approved','not_required',$4)
       RETURNING id,name,email,role,tenant_id`,
      [name, email, passwordHash, tenantId],
    );
    await client.query(
      "INSERT INTO tenant_memberships(tenant_id,user_id,role) VALUES ($1,$2,'system')",
      [tenantId, user.rows[0].id],
    );
    await client.query(
      `INSERT INTO audit_events(tenant_id,actor_id,action,target_type,target_id,metadata)
       VALUES ($1,$2,'super_admin.bootstrap','user',$3,$4::jsonb)`,
      [tenantId, user.rows[0].id, String(user.rows[0].id), JSON.stringify({ source: "operator_cli" })],
    );
    await client.query("COMMIT");
    return { ...user.rows[0], tenant_name: tenantName };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") throw new Error("That email address already has an account.");
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  require("dotenv").config({ path: path.resolve(__dirname, ".env") });
  if (process.env.NODE_ENV !== "production") {
    throw new Error("Admin bootstrap is restricted to NODE_ENV=production.");
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Run this command interactively over SSH; non-interactive input is not accepted.");
  }

  const pool = new Pool(process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
      host: process.env.PGHOST || "localhost",
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || "edupilot",
      user: process.env.PGUSER || "postgres",
      password: process.env.PGPASSWORD || "",
    });
  try {
    await pool.query("SELECT 1 FROM tenants LIMIT 1");
    const name = normalizeAdminName(await promptText("Super Admin full name: "));
    const email = normalizeAdminEmail(await promptText("Admin email: "));
    if (!name) throw new Error("Admin name must contain 1 to 100 characters.");
    if (!email) throw new Error("Enter a valid admin email address.");
    const tenant = await chooseTenant(pool);
    const password = await promptHidden("Admin password (12+ characters, max 72 UTF-8 bytes, input hidden): ");
    const confirmation = await promptHidden("Confirm admin password: ");
    if (!isValidAdminPassword(password)) throw new Error("Admin password must contain at least 12 characters and no more than 72 UTF-8 bytes.");
    if (password !== confirmation) throw new Error("Passwords do not match.");

    console.log(`\nCreate the global Super Admin ${email} with "${tenant.name}" as its base tenant?`);
    const confirmationText = (await promptText('Type "CREATE ADMIN" to continue: ')).trim();
    if (confirmationText !== "CREATE ADMIN") throw new Error("Admin setup cancelled.");

    const admin = await createSuperAdmin(pool, { name, email, password, tenant });
    console.log(`Super Admin created with global access (base tenant ${admin.tenant_id}: "${admin.tenant_name}").`);
    console.log(`Sign in at your deployed site with ${admin.email}, then enable MFA immediately.`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Unable to create Super Admin: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  createSuperAdmin,
  isValidAdminPassword,
  normalizeAdminEmail,
  normalizeAdminName,
};
