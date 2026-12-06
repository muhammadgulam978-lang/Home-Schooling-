const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeStudentRewardPolicy,
  studentRewardCatalogDefaults,
  studentRewardChallengeDefinitions,
  studentRewardRuleDefaults,
} = require("../student-rewards-validation");

function validPolicy() {
  return {
    rules: structuredClone(studentRewardRuleDefaults),
    parentApprovalRequired: true,
    redemptionApprovalRequired: true,
    certificatePreviews: true,
    catalog: studentRewardCatalogDefaults.map(({ id, cost, active }) => ({ id, cost, active })),
  };
}

test("normalizes the complete reward policy and curated in-app catalog", () => {
  const policy = validPolicy();
  policy.rules.lesson = { xp: 25, coins: 8 };
  policy.catalog[0].cost = 125;
  assert.deepEqual(normalizeStudentRewardPolicy(policy), policy);
});

test("rejects unsafe rule values, missing approval settings, and unsupported catalog items", () => {
  const invalidPolicies = [
    { ...validPolicy(), rules: { ...validPolicy().rules, unexpected: { xp: 1, coins: 1 } } },
    { ...validPolicy(), rules: { ...validPolicy().rules, lesson: { xp: -1, coins: 0 } } },
    { ...validPolicy(), parentApprovalRequired: false },
    { ...validPolicy(), redemptionApprovalRequired: undefined },
    { ...validPolicy(), catalog: [{ id: "external-prize", cost: 1, active: true }] },
    { ...validPolicy(), catalog: [{ id: "avatar-frame", cost: 1, active: true }, { id: "avatar-frame", cost: 1, active: true }] },
    { ...validPolicy(), catalog: validPolicy().catalog.map((item) => ({ ...item, cost: 0 })) },
  ];
  for (const policy of invalidPolicies) assert.equal(normalizeStudentRewardPolicy(policy), null);
});

test("defines ten account-backed challenges with valid cadence and reward rules", () => {
  assert.equal(Object.keys(studentRewardChallengeDefinitions).length, 10);
  for (const challenge of Object.values(studentRewardChallengeDefinitions)) {
    assert.ok(["DAILY", "WEEKLY", "MONTHLY"].includes(challenge.cadence));
    assert.ok(challenge.target > 0);
    assert.ok(studentRewardRuleDefaults[challenge.ruleKey]);
  }
});
