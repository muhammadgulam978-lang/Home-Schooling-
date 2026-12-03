const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeRubricCriteria, sumRubricScores } = require("../academy-validation");

test("uses one overall-quality criterion when no rubric is supplied", () => {
  assert.deepEqual(normalizeRubricCriteria(undefined, 20), [
    { criterion: "Overall quality", maxPoints: 20 },
  ]);
});

test("requires rubric criteria to total the assignment maximum", () => {
  assert.deepEqual(normalizeRubricCriteria([
    { criterion: "Accuracy", maxPoints: 6 },
    { criterion: "Reasoning", maxPoints: 4 },
  ], 10), [
    { criterion: "Accuracy", maxPoints: 6 },
    { criterion: "Reasoning", maxPoints: 4 },
  ]);
  assert.equal(normalizeRubricCriteria([{ criterion: "Accuracy", maxPoints: 6 }], 10), null);
});

test("sums only whole-number scores within each criterion and the total maximum", () => {
  const criteria = [
    { criterion: "Accuracy", maxPoints: 6 },
    { criterion: "Reasoning", maxPoints: 4 },
  ];
  assert.equal(sumRubricScores(criteria, [5, 3], 10), 8);
  assert.equal(sumRubricScores(criteria, [7, 2], 10), null);
  assert.equal(sumRubricScores(criteria, [5, 3.5], 10), null);
  assert.equal(sumRubricScores(criteria, [6, 4], 9), null);
});
