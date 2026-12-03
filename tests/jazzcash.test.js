const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  createJazzCashCheckout,
  generateJazzCashTransactionRef,
  verifyJazzCashCallback,
} = require("../jazzcash");

const salt = "sandbox-integrity-salt";

function signedCallback(fields) {
  const values = Object.keys(fields)
    .filter((key) => key.startsWith("pp_") || key.startsWith("ppmpf_"))
    .sort()
    .map((key) => fields[key])
    .filter((value) => value !== "");
  const hash = crypto.createHmac("sha256", salt).update([salt, ...values].join("&")).digest("hex").toUpperCase();
  return { ...fields, pp_SecureHash: hash };
}

test("builds a sandbox checkout with a server-generated integrity hash", () => {
  const checkout = createJazzCashCheckout({
    merchantId: "merchant",
    password: "password",
    integritySalt: salt,
    returnUrl: "http://127.0.0.1:3013/api/payments/jazzcash/return",
    amountPaisa: 150000,
    invoiceRef: "INV-2026-ABCD1234",
    txnRef: "T20261010120000ABCD",
    now: new Date("2026-10-10T07:00:00.000Z"),
  });

  assert.equal(checkout.url, "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/");
  assert.equal(checkout.fields.pp_Amount, "150000");
  assert.equal(checkout.fields.pp_TxnCurrency, "PKR");
  assert.equal(checkout.fields.pp_TxnDateTime, "20261010120000");
  assert.match(checkout.fields.pp_SecureHash, /^[0-9A-F]{64}$/);
});

test("accepts only correctly signed JazzCash callbacks and rejects changed payment status", () => {
  const callback = signedCallback({
    pp_Amount: "150000",
    pp_MerchantID: "merchant",
    pp_ResponseCode: "000",
    pp_ResponseMessage: "Approved",
    pp_TxnRefNo: "T20261010120000ABCD",
  });

  assert.equal(verifyJazzCashCallback(callback, salt), true);
  assert.equal(verifyJazzCashCallback({ ...callback, pp_ResponseCode: "999" }, salt), false);
  assert.equal(verifyJazzCashCallback({ ...callback, pp_SecureHash: "invalid" }, salt), false);
});

test("generates a transaction reference within the gateway's field length", () => {
  const reference = generateJazzCashTransactionRef(new Date("2026-10-10T07:00:00.000Z"));
  assert.match(reference, /^T\d{14}[A-F0-9]{4}$/);
  assert.ok(reference.length <= 20);
});
