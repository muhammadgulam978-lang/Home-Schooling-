"use strict";

require("dotenv").config();
const nodemailer = require("nodemailer");

const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "SMTP_TEST_TO"];
const missing = required.filter((key) => !String(process.env[key] || "").trim());
if (missing.length) {
  console.error(`Missing SMTP test settings: ${missing.join(", ")}`);
  process.exitCode = 1;
} else {
  const port = Number(process.env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("SMTP_PORT must be a whole number between 1 and 65535.");
    process.exitCode = 1;
  } else {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    transport.sendMail({
      from: process.env.SMTP_FROM,
      to: process.env.SMTP_TEST_TO,
      subject: "EduPilot SMTP connectivity test",
      text: "This is an operator-initiated test message. No sign-in or verification code is included.",
    }).then((result) => {
      console.log("Accepted recipients:", result.accepted.length);
      console.log("Rejected recipients:", result.rejected.length);
      console.log("SMTP response:", result.response);
    }).catch((error) => {
      console.error("SMTP test failed:", error.message);
      process.exitCode = 1;
    });
  }
}
