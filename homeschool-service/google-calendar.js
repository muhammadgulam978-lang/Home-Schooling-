const crypto = require("node:crypto");

const GOOGLE_API = "https://www.googleapis.com/calendar/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

class GoogleCalendarError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "GoogleCalendarError";
    this.status = status;
  }
}

function googleConfiguration() {
  const clientId = String(process.env.HOMESCHOOL_GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.HOMESCHOOL_GOOGLE_CLIENT_SECRET || "").trim();
  const redirectUri = String(process.env.HOMESCHOOL_GOOGLE_REDIRECT_URI || "").trim();
  return {
    clientId,
    clientSecret,
    redirectUri,
    configured: Boolean(clientId && clientSecret && redirectUri),
  };
}

function tokenEncryptionKey() {
  const value = String(process.env.HOMESCHOOL_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!/^[\da-f]{64}$/i.test(value)) {
    throw new Error("HOMESCHOOL_TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.");
  }
  return Buffer.from(value, "hex");
}

function encryptToken(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", tokenEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(value) {
  const [iv, tag, encrypted] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  if (!iv || !tag || !encrypted || iv.length !== 12 || tag.length !== 16) {
    throw new Error("Stored Google token could not be decrypted.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", tokenEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

function isoDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function googleEventTimes(event) {
  const start = event.start?.dateTime || (event.start?.date ? `${event.start.date}T00:00:00Z` : null);
  const end = event.end?.dateTime || (event.end?.date ? `${event.end.date}T00:00:00Z` : null);
  const startsAt = isoDate(start);
  const endsAt = isoDate(end);
  if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) return null;
  return {
    startsAt,
    endsAt,
    timezone: event.start?.timeZone || event.end?.timeZone || "UTC",
  };
}

function googleEventPatch(event) {
  return {
    title: String(event.summary || "Untitled event").slice(0, 180),
    description: String(event.description || "").slice(0, 2000),
    location: String(event.location || "").slice(0, 240),
    ...googleEventTimes(event),
    googleEventId: event.id,
    googleEtag: event.etag || null,
    googleUpdatedAt: isoDate(event.updated) || new Date().toISOString(),
    conflictPayload: event,
  };
}

class GoogleCalendarSync {
  constructor(pool, broadcast) {
    this.pool = pool;
    this.broadcast = broadcast;
    this.syncPromise = null;
    this.refreshPromise = null;
    this.pollTimer = null;
  }

  async status() {
    const result = await this.pool.query(
      `SELECT connected_email,calendar_id,last_sync_at,last_sync_error
       FROM homeschool_google_connection WHERE id=1`,
    );
    const row = result.rows[0];
    let encryptionConfigured = true;
    try {
      tokenEncryptionKey();
    } catch {
      encryptionConfigured = false;
    }
    return {
      configured: googleConfiguration().configured && encryptionConfigured,
      connected: Boolean(row),
      email: row?.connected_email || "",
      calendarId: row?.calendar_id || "",
      lastSyncAt: row?.last_sync_at || null,
      lastSyncError: row?.last_sync_error || "",
    };
  }

  async authorizationUrl(adminId) {
    const config = googleConfiguration();
    if (!config.configured) {
      throw new Error("Set HOMESCHOOL_GOOGLE_CLIENT_ID, HOMESCHOOL_GOOGLE_CLIENT_SECRET, and HOMESCHOOL_GOOGLE_REDIRECT_URI first.");
    }
    tokenEncryptionKey();
    const state = crypto.randomBytes(32).toString("base64url");
    const stateHash = crypto.createHash("sha256").update(state).digest("hex");
    await this.pool.query("DELETE FROM homeschool_google_oauth_states WHERE expires_at<=NOW()");
    return this.pool.query(
      `INSERT INTO homeschool_google_oauth_states(state_hash,admin_id,expires_at)
       VALUES ($1,$2,NOW()+INTERVAL '10 minutes')`,
      [stateHash, adminId],
    ).then(() => {
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        response_type: "code",
        scope: "https://www.googleapis.com/auth/calendar.events openid email",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      }).toString();
      return url.toString();
    });
  }

  async completeAuthorization(code, state) {
    const config = googleConfiguration();
    if (!config.configured) throw new Error("Google Calendar OAuth is not configured.");
    const stateHash = crypto.createHash("sha256").update(String(state || "")).digest("hex");
    const savedState = await this.pool.query(
      `DELETE FROM homeschool_google_oauth_states
       WHERE state_hash=$1 AND expires_at>NOW()
       RETURNING admin_id`,
      [stateHash],
    );
    if (!savedState.rowCount) throw new Error("Google Calendar authorization expired or was not initiated here.");

    const tokenBody = new URLSearchParams({
      code: String(code || ""),
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    });
    const tokenResponse = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenBody,
      signal: AbortSignal.timeout(15000),
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new GoogleCalendarError(`Google token exchange failed (${tokenResponse.status}).`, tokenResponse.status);
    }

    const userResponse = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10000),
    });
    const userInfo = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok || !userInfo.email) {
      throw new GoogleCalendarError("Google did not return the authorized account email.", userResponse.status);
    }

    const prior = await this.pool.query(
      "SELECT refresh_token_encrypted FROM homeschool_google_connection WHERE id=1",
    );
    const refreshToken = tokenData.refresh_token
      || (prior.rows[0] ? decryptToken(prior.rows[0].refresh_token_encrypted) : null);
    if (!refreshToken) {
      throw new Error("Google did not provide a refresh token. Reconnect and approve offline access.");
    }
    await this.pool.query(
      `INSERT INTO homeschool_google_connection
         (id,connected_by,connected_email,calendar_id,access_token_encrypted,
          refresh_token_encrypted,access_token_expires_at,sync_token,last_sync_error,updated_at)
       VALUES (1,$1,$2,$3,$4,$5,$6,NULL,NULL,NOW())
       ON CONFLICT (id) DO UPDATE SET
         connected_by=EXCLUDED.connected_by,
         connected_email=EXCLUDED.connected_email,
         access_token_encrypted=EXCLUDED.access_token_encrypted,
         refresh_token_encrypted=EXCLUDED.refresh_token_encrypted,
         access_token_expires_at=EXCLUDED.access_token_expires_at,
         sync_token=NULL,last_sync_error=NULL,updated_at=NOW()`,
      [
        savedState.rows[0].admin_id,
        String(userInfo.email).slice(0, 320),
        String(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary").slice(0, 320),
        encryptToken(tokenData.access_token),
        encryptToken(refreshToken),
        new Date(Date.now() + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000),
      ],
    );
    try {
      await this.syncNow();
    } catch (error) {
      console.error("Google Calendar connected, but initial sync needs attention:", error.message);
    }
    return this.status();
  }

  startPolling() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      this.pool.query("SELECT 1 FROM homeschool_google_connection WHERE id=1")
        .then((connection) => connection.rowCount ? this.syncNow() : null)
        .catch((error) => console.error("Google Calendar sync failed:", error.message));
    }, 45000);
    this.pollTimer.unref();
  }

  async stop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    await this.syncPromise?.catch(() => {});
  }

  async disconnect() {
    const result = await this.pool.query(
      "SELECT refresh_token_encrypted FROM homeschool_google_connection WHERE id=1",
    );
    if (!result.rowCount) return;
    const config = googleConfiguration();
    if (!config.configured) {
      throw new Error("Google OAuth configuration is missing; the connection was retained so its token can be revoked safely.");
    }
    const body = new URLSearchParams({ token: decryptToken(result.rows[0].refresh_token_encrypted) });
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      throw new GoogleCalendarError(`Google token revocation failed (${response.status}); connection was retained.`, response.status);
    }
    await this.pool.query("DELETE FROM homeschool_google_connection WHERE id=1");
    await this.pool.query(
      `UPDATE homeschool_calendar_events SET sync_status='local_only',sync_error=NULL
       WHERE deleted_at IS NULL`,
    );
    this.broadcast({ type: "calendar-updated", reason: "google-disconnected" });
  }

  async syncNow() {
    if (this.syncPromise) return this.syncPromise;
    this.syncPromise = this.runSync().finally(() => {
      this.syncPromise = null;
    });
    return this.syncPromise;
  }

  async runSync() {
    const connected = await this.pool.query(
      "SELECT sync_token FROM homeschool_google_connection WHERE id=1",
    );
    if (!connected.rowCount) throw new Error("Connect a Google Calendar before syncing.");
    try {
      let syncToken = connected.rows[0].sync_token;
      let fullSync = !syncToken;
      let pageToken = null;
      let nextSyncToken = null;
      const outboundIds = new Set();
      do {
        const query = new URLSearchParams({ maxResults: "2500", showDeleted: "true", singleEvents: "true" });
        if (syncToken) query.set("syncToken", syncToken);
        else query.set("timeMin", new Date(Date.now() - 90 * 86400000).toISOString());
        if (pageToken) query.set("pageToken", pageToken);
        let response;
        try {
          response = await this.googleRequest(
            `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events?${query}`,
          );
        } catch (error) {
          if (error.status === 410 && syncToken && fullSync === false) {
            await this.pool.query(
              "UPDATE homeschool_google_connection SET sync_token=NULL WHERE id=1",
            );
            syncToken = null;
            fullSync = true;
            pageToken = null;
            continue;
          }
          throw error;
        }
        for (const event of response.items || []) {
          const outbound = await this.applyGoogleEvent(event);
          if (outbound) outboundIds.add(outbound);
        }
        pageToken = response.nextPageToken || null;
        nextSyncToken = response.nextSyncToken || nextSyncToken;
      } while (pageToken);

      if (nextSyncToken) {
        await this.pool.query(
          `UPDATE homeschool_google_connection
           SET sync_token=$1,last_sync_at=NOW(),last_sync_error=NULL,updated_at=NOW()
           WHERE id=1`,
          [nextSyncToken],
        );
      } else {
        await this.pool.query(
          "UPDATE homeschool_google_connection SET last_sync_at=NOW(),last_sync_error=NULL,updated_at=NOW() WHERE id=1",
        );
      }
      const pending = await this.pool.query(
        `SELECT id FROM homeschool_calendar_events
         WHERE sync_status='pending' OR (source='homeschool' AND google_event_id IS NULL AND deleted_at IS NULL)
         ORDER BY created_at LIMIT 100`,
      );
      for (const row of pending.rows) outboundIds.add(row.id);
      for (const eventId of outboundIds) await this.pushEvent(eventId);
      this.broadcast({ type: "calendar-updated", reason: "google-sync" });
      return this.status();
    } catch (error) {
      await this.pool.query(
        "UPDATE homeschool_google_connection SET last_sync_error=$1,updated_at=NOW() WHERE id=1",
        [String(error.message).slice(0, 500)],
      );
      this.broadcast({ type: "calendar-updated", reason: "google-sync-error" });
      throw error;
    }
  }

  async applyGoogleEvent(remoteEvent) {
    const candidateId = remoteEvent.extendedProperties?.private?.homeschoolEventId;
    const privateId = candidateId && /^[0-9a-f-]{36}$/i.test(candidateId) ? candidateId : null;
    const result = await this.pool.query(
      `SELECT * FROM homeschool_calendar_events
       WHERE google_event_id=$1 OR ($2::uuid IS NOT NULL AND id=$2)
       LIMIT 1`,
      [remoteEvent.id, privateId],
    );
    const existing = result.rows[0];
    if (remoteEvent.status === "cancelled") {
      if (existing && !existing.deleted_at) {
        await this.pool.query(
          `UPDATE homeschool_calendar_events SET deleted_at=NOW(),sync_status='synced',
           sync_error=NULL,google_etag=$2,google_updated_at=$3,last_synced_google_at=$3,
           last_synced_local_at=NOW(),updated_at=NOW() WHERE id=$1`,
          [existing.id, remoteEvent.etag || null, isoDate(remoteEvent.updated)],
        );
        this.broadcast({ type: "calendar-updated", reason: "google-event-cancelled" });
      }
      return null;
    }
    const mapped = googleEventPatch(remoteEvent);
    if (!mapped.startsAt) return null;
    if (!existing) {
      const eventId = privateId && /^[0-9a-f-]{36}$/i.test(privateId) ? privateId : crypto.randomUUID();
      const inserted = await this.pool.query(
        `INSERT INTO homeschool_calendar_events
           (id,title,description,location,starts_at,ends_at,timezone,google_event_id,
            google_etag,google_updated_at,last_synced_local_at,last_synced_google_at,
            sync_status,source,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),$10,'synced','google',NOW(),NOW())
         ON CONFLICT (google_event_id) DO NOTHING
         RETURNING id`,
        [
          eventId, mapped.title, mapped.description, mapped.location, mapped.startsAt,
          mapped.endsAt, mapped.timezone, mapped.googleEventId, mapped.googleEtag,
          mapped.googleUpdatedAt,
        ],
      );
      if (inserted.rowCount) {
        this.broadcast({ type: "calendar-updated", reason: "google-event-imported" });
        return null;
      }
      return null;
    }

    const localChanged = existing.last_synced_local_at
      && new Date(existing.updated_at).getTime() > new Date(existing.last_synced_local_at).getTime() + 1000;
    const remoteChanged = !existing.last_synced_google_at
      || new Date(mapped.googleUpdatedAt).getTime() > new Date(existing.last_synced_google_at).getTime() + 1000;
    if (localChanged && remoteChanged) {
      await this.pool.query(
        `UPDATE homeschool_calendar_events
         SET sync_status='conflict',sync_error='Both calendars changed this event.',
             google_conflict_payload=$2,google_etag=$3,google_updated_at=$4
         WHERE id=$1`,
        [existing.id, remoteEvent, mapped.googleEtag, mapped.googleUpdatedAt],
      );
      this.broadcast({ type: "calendar-updated", reason: "google-conflict" });
      return null;
    }
    if (localChanged && !remoteChanged) return existing.id;
    if (remoteChanged) {
      await this.pool.query(
        `UPDATE homeschool_calendar_events
         SET title=$2,description=$3,location=$4,starts_at=$5,ends_at=$6,timezone=$7,
             google_event_id=$8,google_etag=$9,google_updated_at=$10,
             last_synced_local_at=NOW(),last_synced_google_at=$10,google_conflict_payload=NULL,
             sync_status='synced',sync_error=NULL,source='google',updated_at=NOW()
         WHERE id=$1`,
        [
          existing.id, mapped.title, mapped.description, mapped.location, mapped.startsAt,
          mapped.endsAt, mapped.timezone, mapped.googleEventId, mapped.googleEtag,
          mapped.googleUpdatedAt,
        ],
      );
      this.broadcast({ type: "calendar-updated", reason: "google-event-updated" });
      return null;
    }
    return null;
  }

  async pushEvent(eventId) {
    const eventResult = await this.pool.query(
      "SELECT * FROM homeschool_calendar_events WHERE id=$1",
      [eventId],
    );
    const event = eventResult.rows[0];
    if (!event) return;
    const connection = await this.pool.query("SELECT id FROM homeschool_google_connection WHERE id=1");
    if (!connection.rowCount) {
      await this.pool.query(
        `UPDATE homeschool_calendar_events SET sync_status='local_only',sync_error=NULL
         WHERE id=$1 AND sync_status<>'conflict'`,
        [eventId],
      );
      return;
    }
    try {
      if (event.deleted_at) {
        if (event.google_event_id) {
          try {
            await this.googleRequest(
              `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events/${encodeURIComponent(event.google_event_id)}`,
              { method: "DELETE", ifMatch: event.google_etag },
            );
          } catch (error) {
            if (error.status !== 404 && error.status !== 410) throw error;
          }
        }
        await this.pool.query(
          "UPDATE homeschool_calendar_events SET sync_status='synced',sync_error=NULL WHERE id=$1",
          [eventId],
        );
        return;
      }
      let remote;
      if (!event.google_event_id) {
        const searchParams = new URLSearchParams({
          privateExtendedProperty: `homeschoolEventId=${event.id}`,
          maxResults: "1",
        });
        const found = await this.googleRequest(
          `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events?${searchParams}`,
        );
        remote = found.items?.[0];
      }
      const payload = {
        summary: event.title,
        description: event.description,
        location: event.location,
        start: { dateTime: new Date(event.starts_at).toISOString(), timeZone: event.timezone },
        end: { dateTime: new Date(event.ends_at).toISOString(), timeZone: event.timezone },
        extendedProperties: { private: { homeschoolEventId: event.id } },
      };
      if (remote) {
        event.google_event_id = remote.id;
        event.google_etag = remote.etag;
      }
      if (event.google_event_id) {
        remote = await this.googleRequest(
          `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events/${encodeURIComponent(event.google_event_id)}`,
          { method: "PATCH", body: payload, ifMatch: event.google_etag },
        );
      } else {
        remote = await this.googleRequest(
          `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events`,
          { method: "POST", body: payload },
        );
      }
      const remoteUpdated = isoDate(remote.updated) || new Date().toISOString();
      await this.pool.query(
        `UPDATE homeschool_calendar_events
         SET google_event_id=$2,google_etag=$3,google_updated_at=$4,last_synced_local_at=updated_at,
             last_synced_google_at=$4,google_conflict_payload=NULL,sync_status='synced',
             sync_error=NULL,updated_at=updated_at
         WHERE id=$1`,
        [eventId, remote.id, remote.etag || null, remoteUpdated],
      );
    } catch (error) {
      if (error.status === 412 && event.google_event_id) {
        try {
          const latest = await this.googleRequest(
            `/calendars/${encodeURIComponent(process.env.HOMESCHOOL_GOOGLE_CALENDAR_ID || "primary")}/events/${encodeURIComponent(event.google_event_id)}`,
          );
          await this.pool.query(
            `UPDATE homeschool_calendar_events
             SET sync_status='conflict',sync_error='Google Calendar changed this event at the same time.',
                 google_conflict_payload=$2,google_etag=$3,google_updated_at=$4
             WHERE id=$1`,
            [eventId, latest, latest.etag || null, isoDate(latest.updated)],
          );
          return;
        } catch (conflictError) {
          error = conflictError;
        }
      }
      await this.pool.query(
        `UPDATE homeschool_calendar_events SET sync_status='error',sync_error=$2
         WHERE id=$1`,
        [eventId, String(error.message).slice(0, 500)],
      );
    }
    this.broadcast({ type: "calendar-updated", reason: "google-event-pushed" });
  }

  async resolveConflict(eventId, source, adminId) {
    const result = await this.pool.query(
      "SELECT * FROM homeschool_calendar_events WHERE id=$1 AND sync_status='conflict'",
      [eventId],
    );
    const event = result.rows[0];
    if (!event || !event.google_conflict_payload) {
      throw new Error("This calendar event has no pending Google conflict.");
    }
    if (source === "google") {
      const remote = event.google_conflict_payload;
      if (remote.status === "cancelled") {
        await this.pool.query(
          `UPDATE homeschool_calendar_events SET deleted_at=NOW(),sync_status='synced',
           sync_error=NULL,google_conflict_payload=NULL,last_synced_local_at=NOW(),
           last_synced_google_at=$2,updated_at=NOW() WHERE id=$1`,
          [eventId, isoDate(remote.updated)],
        );
      } else {
        const mapped = googleEventPatch(remote);
        if (!mapped.startsAt) throw new Error("The Google event has invalid start or end times.");
        await this.pool.query(
          `UPDATE homeschool_calendar_events
           SET title=$2,description=$3,location=$4,starts_at=$5,ends_at=$6,timezone=$7,
               google_etag=$8,google_updated_at=$9,last_synced_local_at=NOW(),
               last_synced_google_at=$9,google_conflict_payload=NULL,sync_status='synced',
               sync_error=NULL,source='google',updated_at=NOW()
           WHERE id=$1`,
          [
            eventId, mapped.title, mapped.description, mapped.location, mapped.startsAt,
            mapped.endsAt, mapped.timezone, mapped.googleEtag, mapped.googleUpdatedAt,
          ],
        );
      }
    } else if (source === "homeschool") {
      const remote = event.google_conflict_payload;
      await this.pool.query(
        `UPDATE homeschool_calendar_events SET google_etag=$2,google_updated_at=$3,
         sync_status='pending',sync_error=NULL,google_conflict_payload=NULL
         WHERE id=$1`,
        [eventId, remote.etag || null, isoDate(remote.updated)],
      );
      await this.pushEvent(eventId);
      const refreshed = await this.pool.query(
        "SELECT sync_status FROM homeschool_calendar_events WHERE id=$1",
        [eventId],
      );
      if (refreshed.rows[0]?.sync_status === "conflict") {
        throw new Error("Google Calendar changed again while resolving. Review the event and retry.");
      }
    } else {
      throw new Error("Choose Google or Home School as the version to keep.");
    }
    await this.pool.query(
      `INSERT INTO homeschool_audit_events(admin_id,action,target_type,target_id,details)
       VALUES ($1,'calendar.conflict.resolved','calendar_event',$2,$3)`,
      [adminId, eventId, { kept: source }],
    );
    this.broadcast({ type: "calendar-updated", reason: "google-conflict-resolved" });
  }

  async googleRequest(path, options = {}, retryUnauthorized = true) {
    const accessToken = await this.getAccessToken();
    const headers = { Authorization: `Bearer ${accessToken}` };
    if (options.body) headers["Content-Type"] = "application/json";
    if (options.ifMatch) headers["If-Match"] = options.ifMatch;
    const response = await fetch(`${GOOGLE_API}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401 && retryUnauthorized) {
      await this.getAccessToken(true);
      return this.googleRequest(path, options, false);
    }
    if (response.status === 204) return {};
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.error?.message || `Google Calendar API returned ${response.status}.`;
      throw new GoogleCalendarError(String(message).slice(0, 500), response.status);
    }
    return data;
  }

  async getAccessToken(forceRefresh = false) {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = this.refreshAccessToken(forceRefresh).finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  async refreshAccessToken(forceRefresh) {
    const result = await this.pool.query(
      `SELECT access_token_encrypted,refresh_token_encrypted,access_token_expires_at
       FROM homeschool_google_connection WHERE id=1`,
    );
    if (!result.rowCount) throw new Error("Google Calendar is not connected.");
    const connection = result.rows[0];
    if (!forceRefresh && new Date(connection.access_token_expires_at).getTime() > Date.now() + 60000) {
      return decryptToken(connection.access_token_encrypted);
    }
    const config = googleConfiguration();
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: decryptToken(connection.refresh_token_encrypted),
      grant_type: "refresh_token",
    });
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15000),
    });
    const tokenData = await response.json().catch(() => ({}));
    if (!response.ok || !tokenData.access_token) {
      throw new GoogleCalendarError(`Google token refresh failed (${response.status}); reconnect the calendar.`, response.status);
    }
    await this.pool.query(
      `UPDATE homeschool_google_connection
       SET access_token_encrypted=$1,access_token_expires_at=$2,
           refresh_token_encrypted=COALESCE($3,refresh_token_encrypted),updated_at=NOW()
       WHERE id=1`,
      [
        encryptToken(tokenData.access_token),
        new Date(Date.now() + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000),
        tokenData.refresh_token ? encryptToken(tokenData.refresh_token) : null,
      ],
    );
    return tokenData.access_token;
  }
}

module.exports = { GoogleCalendarSync };
