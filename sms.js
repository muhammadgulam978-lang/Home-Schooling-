"use strict";

async function sendSms({ url: endpoint, apiKey, from, to, message, fetchImpl = fetch }) {
  if (!endpoint || !apiKey) {
    throw new Error("SMS delivery is unavailable. Configure SMS_API_URL and SMS_API_KEY for this server.");
  }
  if (typeof to !== "string" || !to || typeof message !== "string" || !message) {
    throw new Error("SMS recipient and message are required.");
  }

  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("SMS_API_URL must be a valid HTTPS URL.");
  }
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!["https:", ...(isLoopback ? ["http:"] : [])].includes(url.protocol)
      || url.username || url.password) {
    throw new Error("SMS_API_URL must use HTTPS (or loopback HTTP) and must not contain credentials.");
  }

  const response = await fetchImpl(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ to, from: from || undefined, message }),
  });
  if (!response.ok) throw new Error(`SMS provider returned HTTP ${response.status}.`);
  return { provider: "sms-api", status: "sent" };
}

module.exports = { sendSms };
