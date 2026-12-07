require("dotenv").config();

const { createPool, initializeSchema } = require("./database");

async function main() {
  const pool = createPool();
  try {
    await initializeSchema(pool);
    console.log("Home School database initialized.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Unable to initialize the Home School database:", error.message);
  process.exitCode = 1;
});
