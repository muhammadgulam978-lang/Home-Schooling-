"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sendSms } = require("../sms");

test("sends a bearer-authenticated SMS with the configured provider payload", async () => {
  let request;
  const result = await sendSms({
    url: "https://sms.example.test/messages",
    apiKey: "test-key",
    from: "EduPilot",
    to: "+923001234567",
    message: "Your verification code is 123456.",
    fetchImpl: async (url, options) => {
      request = { url: String(url), ...options };
      return { ok: true, status: 202 };
    },
  });

  assert.deepEqual(result, { provider: "sms-api", status: "sent" });
  assert.equal(request.url, "https://sms.example.test/messages");
  assert.equal(request.method, "POST");
  assert.equal(request.redirect, "error");
  assert.equal(request.headers.Authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(request.body), {
    to: "+923001234567",
    from: "EduPilot",
    message: "Your verification code is 123456.",
  });
  assert.ok(request.signal);
});

test("rejects unconfigured or unsafe SMS endpoints before sending", async () => {
  const fetchImpl = async () => {
    throw new Error("SMS provider must not be called");
  };
  await assert.rejects(
    sendSms({ url: "", apiKey: "", to: "+923001234567", message: "test", fetchImpl }),
    /Configure SMS_API_URL and SMS_API_KEY/,
  );
  await assert.rejects(
    sendSms({ url: "http://sms.example.test/messages", apiKey: "test-key", to: "+923001234567", message: "test", fetchImpl }),
    /must use HTTPS/,
  );
  await assert.rejects(
    sendSms({ url: "https://user:pass@sms.example.test/messages", apiKey: "test-key", to: "+923001234567", message: "test", fetchImpl }),
    /must use HTTPS/,
  );
});

test("surfaces non-success SMS provider responses", async () => {
  await assert.rejects(
    sendSms({
      url: "https://sms.example.test/messages",
      apiKey: "test-key",
      to: "+923001234567",
      message: "test",
      fetchImpl: async () => ({ ok: false, status: 429 }),
    }),
    /SMS provider returned HTTP 429/,
  );
});
