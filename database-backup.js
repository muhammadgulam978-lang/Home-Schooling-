require("dotenv").config();

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pipeline } = require("node:stream/promises");
const { Client } = require("pg");

const magic = Buffer.from("EPDBAK01");
const nonceBytes = 12;
const tagBytes = 16;
const headerBytes = magic.length + nonceBytes;
const backupPattern = /^edupilot-db-(main|homeschool)-(\d{8}T\d{6}Z)-([a-f0-9]{8})\.epbak$/;

function backupDirectory() {
  return path.resolve(process.env.BACKUP_DIRECTORY || path.join(__dirname, "private-backups"));
}

function ensureBackupDirectory() {
  const directory = backupDirectory();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

function encryptionKey() {
  const configured = String(process.env.BACKUP_ENCRYPTION_KEY || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(configured)) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be configured as 64 hexadecimal characters.");
  }
  return Buffer.from(configured, "hex");
}

function pgEnvironment(connectionString) {
  const env = { ...process.env };
  if (!connectionString) return env;
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Database backup connection must use PostgreSQL.");
  }
  env.PGHOST = url.hostname;
  env.PGPORT = url.port || "5432";
  env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  env.PGUSER = decodeURIComponent(url.username);
  env.PGPASSWORD = decodeURIComponent(url.password);
  const sslMode = url.searchParams.get("sslmode");
  if (sslMode) env.PGSSLMODE = sslMode;
  return env;
}

function databaseConnection(label) {
  if (label === "main") {
    const url = String(process.env.DATABASE_URL || "").trim();
    if (url) return pgEnvironment(url);
    if (!process.env.PGDATABASE || !process.env.PGUSER) {
      throw new Error("Set DATABASE_URL or PGDATABASE and PGUSER for the main database.");
    }
    return { ...process.env };
  }
  if (label === "homeschool") {
    const url = String(process.env.HOMESCHOOL_DATABASE_URL || "").trim();
    if (!url) throw new Error("HOMESCHOOL_DATABASE_URL is not configured.");
    return pgEnvironment(url);
  }
  throw new Error("Unknown database backup target.");
}

function targetDatabaseName(env) {
  const database = String(env.PGDATABASE || "");
  if (!/^[a-zA-Z0-9_-]+$/.test(database) || database === "postgres" || database === "template0" || database === "template1") {
    throw new Error("Restore target must be a named application database, not a PostgreSQL maintenance/template database.");
  }
  if (!env.PGUSER) throw new Error("The PostgreSQL restore role is not configured.");
  return database;
}

async function assertCanReplaceDatabase(env) {
  const client = new Client({
    host: env.PGHOST,
    port: Number(env.PGPORT || 5432),
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    ssl: env.PGSSLMODE === "disable"
      ? false
      : env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined,
  });
  let connected = false;
  try {
    await client.connect();
    connected = true;
    const result = await client.query(
      "SELECT rolsuper OR rolcreatedb AS allowed FROM pg_roles WHERE rolname=current_user",
    );
    if (!result.rows[0]?.allowed) {
      throw new Error("The configured PostgreSQL role needs SUPERUSER or CREATEDB permission for full database restore.");
    }
  } finally {
    if (connected) await client.end();
  }
}

function runCommand(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 8192) stderr += chunk.slice(0, 8192 - stderr.length);
    });
    child.once("error", (error) => reject(new Error(`${command} could not start: ${error.message}`)));
    child.once("close", (code) => {
      if (code === 0) return resolve();
      reject(new Error(`${command} exited with code ${code}: ${stderr.trim() || "No details returned."}`));
    });
  });
}

async function encryptDump(dumpPath, backupPath, key) {
  const nonce = crypto.randomBytes(nonceBytes);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const output = fs.createWriteStream(backupPath, { flags: "wx", mode: 0o600 });
  output.write(Buffer.concat([magic, nonce]));
  await pipeline(fs.createReadStream(dumpPath), cipher, output);
  fs.appendFileSync(backupPath, cipher.getAuthTag());
}

async function decryptBackup(backupPath, outputPath, key) {
  const stat = fs.statSync(backupPath);
  if (!stat.isFile() || stat.size <= headerBytes + tagBytes) {
    throw new Error("Backup file is too small to be a valid encrypted database snapshot.");
  }
  const fd = fs.openSync(backupPath, "r");
  let header;
  let tag;
  try {
    header = Buffer.alloc(headerBytes);
    tag = Buffer.alloc(tagBytes);
    fs.readSync(fd, header, 0, header.length, 0);
    fs.readSync(fd, tag, 0, tag.length, stat.size - tagBytes);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.subarray(0, magic.length).equals(magic)) {
    throw new Error("Backup file header is invalid or unsupported.");
  }
  const nonce = header.subarray(magic.length);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  await pipeline(
    fs.createReadStream(backupPath, { start: headerBytes, end: stat.size - tagBytes - 1 }),
    decipher,
    fs.createWriteStream(outputPath, { flags: "wx", mode: 0o600 }),
  );
}

function backupFilename(label) {
  const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `edupilot-db-${label}-${timestamp}-${crypto.randomBytes(4).toString("hex")}.epbak`;
}

function resolveBackup(filename) {
  if (typeof filename !== "string" || !backupPattern.test(filename) || path.basename(filename) !== filename) {
    throw new Error("Choose a valid EduPilot encrypted database backup filename.");
  }
  const backupPath = path.join(ensureBackupDirectory(), filename);
  if (!fs.existsSync(backupPath) || !fs.statSync(backupPath).isFile()) {
    throw new Error("The requested database backup does not exist.");
  }
  return backupPath;
}

function pruneExpiredBackups() {
  const directory = ensureBackupDirectory();
  const days = Number(process.env.BACKUP_RETENTION_DAYS || 30);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error("BACKUP_RETENTION_DAYS must be a whole number from 1 to 3650.");
  }
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  for (const filename of fs.readdirSync(directory)) {
    if (!backupPattern.test(filename)) continue;
    const backupPath = path.join(directory, filename);
    const stat = fs.statSync(backupPath);
    if (stat.isFile() && stat.mtimeMs < cutoff) fs.unlinkSync(backupPath);
  }
}

async function createDatabaseBackup(label) {
  const key = encryptionKey();
  const env = databaseConnection(label);
  const directory = ensureBackupDirectory();
  const noncePart = crypto.randomBytes(4).toString("hex");
  const filename = backupFilename(label).replace(/-[a-f0-9]{8}\.epbak$/, `-${noncePart}.epbak`);
  const backupPath = path.join(directory, filename);
  const dumpPath = path.join(directory, `.tmp-${crypto.randomUUID()}.dump`);
  try {
    await runCommand("pg_dump", ["--format=custom", "--no-owner", "--no-acl", "--file", dumpPath], env);
    await encryptDump(dumpPath, backupPath, key);
    pruneExpiredBackups();
    return { filename, sizeBytes: fs.statSync(backupPath).size };
  } catch (error) {
    fs.rmSync(backupPath, { force: true });
    throw error;
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }
}

async function createAllBackups() {
  const results = [await createDatabaseBackup("main")];
  if (String(process.env.HOMESCHOOL_DATABASE_URL || "").trim()) {
    results.push(await createDatabaseBackup("homeschool"));
  }
  return results;
}

function listBackups() {
  const directory = ensureBackupDirectory();
  return fs.readdirSync(directory)
    .filter((filename) => backupPattern.test(filename))
    .map((filename) => {
      const stat = fs.statSync(path.join(directory, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        target: filename.split("-")[2],
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

async function verifyBackup(filename) {
  const backupPath = resolveBackup(filename);
  const label = filename.split("-")[2];
  const key = encryptionKey();
  const dumpPath = path.join(ensureBackupDirectory(), `.verify-${crypto.randomUUID()}.dump`);
  try {
    await decryptBackup(backupPath, dumpPath, key);
    await runCommand("pg_restore", ["--list", dumpPath], databaseConnection(label));
    const stat = fs.statSync(backupPath);
    return { filename, target: label, sizeBytes: stat.size, verified: true };
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }
}

async function restoreDatabaseBackup(filename, confirmed) {
  if (!confirmed) throw new Error("Database restore requires explicit operator confirmation.");
  const verification = await verifyBackup(filename);
  const backupPath = resolveBackup(filename);
  const dumpPath = path.join(ensureBackupDirectory(), `.restore-${crypto.randomUUID()}.dump`);
  try {
    await decryptBackup(backupPath, dumpPath, encryptionKey());
    const env = databaseConnection(verification.target);
    const database = targetDatabaseName(env);
    await assertCanReplaceDatabase(env);
    await runCommand(
      "dropdb",
      ["--if-exists", "--force", "--maintenance-db=postgres", database],
      env,
    );
    await runCommand("createdb", ["--maintenance-db=postgres", `--owner=${env.PGUSER}`, database], env);
    await runCommand("pg_restore", ["--exit-on-error", "--no-owner", "--no-acl", `--dbname=${database}`, dumpPath], env);
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }
}

async function cli() {
  const [command, filename] = process.argv.slice(2);
  if (command === "backup") {
    const results = await createAllBackups();
    results.forEach(({ filename: name, sizeBytes }) => console.log(`${name} (${sizeBytes} bytes)`));
    return;
  }
  if (command === "list") {
    listBackups().forEach((item) => console.log(`${item.createdAt} ${item.target} ${item.filename} ${item.sizeBytes} bytes`));
    return;
  }
  if (command === "verify" && filename) {
    const result = await verifyBackup(filename);
    console.log(`Verified encrypted ${result.target} database backup: ${result.filename}`);
    return;
  }
  if (command === "restore" && filename) {
    console.error("WARNING: restore replaces objects and data in the configured target database.");
    console.error(`Target: ${filename.split("-")[2]} · ${filename}`);
    const readline = require("node:readline/promises");
    const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await terminal.question('Type "RESTORE" to continue: ');
    terminal.close();
    if (answer !== "RESTORE") throw new Error("Restore cancelled.");
    await restoreDatabaseBackup(filename, true);
    console.log("Database restore completed.");
    return;
  }
  throw new Error("Use: node database-backup.js backup | list | verify <filename> | restore <filename>");
}

if (require.main === module) {
  cli().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  createAllBackups,
  listBackups,
  restoreDatabaseBackup,
  verifyBackup,
};
