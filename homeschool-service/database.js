const { Pool } = require("pg");

function createPool() {
  const connectionString = String(process.env.HOMESCHOOL_DATABASE_URL || "").trim();
  if (!connectionString) {
    throw new Error("HOMESCHOOL_DATABASE_URL must point to a dedicated Home School database.");
  }
  const serviceUrl = new URL(connectionString);
  const servicePort = serviceUrl.port || "5432";
  const databaseName = decodeURIComponent(serviceUrl.pathname.slice(1));
  if (!databaseName || databaseName.toLowerCase() === "edupilot") {
    throw new Error("Home School requires its own database; do not point it at the EduPilot database.");
  }
  const academyUrl = process.env.DATABASE_URL
    ? new URL(process.env.DATABASE_URL)
    : null;
  const academy = academyUrl
    ? {
      host: academyUrl.hostname,
      port: academyUrl.port || "5432",
      database: decodeURIComponent(academyUrl.pathname.slice(1)),
    }
    : {
      host: String(process.env.PGHOST || "localhost"),
      port: String(process.env.PGPORT || "5432"),
      database: String(process.env.PGDATABASE || "edupilot"),
    };
  const normalizeHost = (host) => {
    const value = String(host).toLowerCase().replace(/^\[|\]$/g, "");
    return value === "localhost" || value === "::1" || value.startsWith("127.")
      ? "loopback"
      : value;
  };
  if (databaseName.toLowerCase() === academy.database.toLowerCase()
      && servicePort === academy.port
      && normalizeHost(serviceUrl.hostname) === normalizeHost(academy.host)) {
    throw new Error("Home School must use a different PostgreSQL database from EduPilot.");
  }
  return new Pool({
    connectionString,
    application_name: "homeschool-service",
    connectionTimeoutMillis: 10000,
  });
}

async function initializeSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS homeschool_admins (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS homeschool_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id UUID NOT NULL REFERENCES homeschool_admins(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS homeschool_sessions_expiry_idx
      ON homeschool_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS homeschool_learners (
      id UUID PRIMARY KEY,
      display_name TEXT NOT NULL,
      grade TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS homeschool_calendar_events (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      timezone TEXT NOT NULL,
      google_event_id TEXT UNIQUE,
      google_etag TEXT,
      google_updated_at TIMESTAMPTZ,
      last_synced_local_at TIMESTAMPTZ,
      last_synced_google_at TIMESTAMPTZ,
      google_conflict_payload JSONB,
      sync_status TEXT NOT NULL DEFAULT 'local_only'
        CHECK (sync_status IN ('local_only','pending','synced','error','conflict')),
      sync_error TEXT,
      source TEXT NOT NULL DEFAULT 'homeschool'
        CHECK (source IN ('homeschool','google')),
      deleted_at TIMESTAMPTZ,
      created_by UUID REFERENCES homeschool_admins(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (ends_at > starts_at)
    );
    CREATE INDEX IF NOT EXISTS homeschool_events_time_idx
      ON homeschool_calendar_events(starts_at) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS homeschool_event_learners (
      event_id UUID NOT NULL REFERENCES homeschool_calendar_events(id) ON DELETE CASCADE,
      learner_id UUID NOT NULL REFERENCES homeschool_learners(id),
      PRIMARY KEY (event_id, learner_id)
    );
    CREATE TABLE IF NOT EXISTS homeschool_attendance (
      event_id UUID NOT NULL,
      learner_id UUID NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present','absent','excused')),
      note TEXT NOT NULL DEFAULT '',
      marked_by UUID NOT NULL REFERENCES homeschool_admins(id),
      marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, learner_id),
      FOREIGN KEY (event_id, learner_id)
        REFERENCES homeschool_event_learners(event_id, learner_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS homeschool_audit_events (
      id BIGSERIAL PRIMARY KEY,
      admin_id UUID REFERENCES homeschool_admins(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS homeschool_google_connection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      connected_by UUID NOT NULL REFERENCES homeschool_admins(id),
      connected_email TEXT NOT NULL,
      calendar_id TEXT NOT NULL DEFAULT 'primary',
      access_token_encrypted TEXT NOT NULL,
      refresh_token_encrypted TEXT NOT NULL,
      access_token_expires_at TIMESTAMPTZ NOT NULL,
      sync_token TEXT,
      last_sync_at TIMESTAMPTZ,
      last_sync_error TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS homeschool_google_oauth_states (
      state_hash TEXT PRIMARY KEY,
      admin_id UUID NOT NULL REFERENCES homeschool_admins(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);
}

module.exports = { createPool, initializeSchema };
