const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const { createPool, initializeSchema } = require("./database");

async function main() {
  const email = String(process.env.HOMESCHOOL_ADMIN_EMAIL || "").trim().toLowerCase();
  const displayName = String(process.env.HOMESCHOOL_ADMIN_NAME || "").trim();
  const password = String(process.env.HOMESCHOOL_ADMIN_PASSWORD || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Set a valid HOMESCHOOL_ADMIN_EMAIL before creating the admin.");
  }
  if (!displayName || displayName.length > 120) {
    throw new Error("Set HOMESCHOOL_ADMIN_NAME to a name of 1 to 120 characters.");
  }
  if (password.length < 12 || password.length > 200) {
    throw new Error("HOMESCHOOL_ADMIN_PASSWORD must be between 12 and 200 characters.");
  }

  const pool = createPool();
  try {
    await initializeSchema(pool);
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO homeschool_admins(id,email,display_name,password_hash)
       VALUES ($1,$2,$3,$4)`,
      [crypto.randomUUID(), email, displayName, passwordHash],
    );
    console.log("Home School administrator created.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
