function normalizeRubricCriteria(value, maxScore) {
  if (!Number.isInteger(maxScore) || maxScore < 1 || maxScore > 1000) return null;
  if (value !== undefined && !Array.isArray(value)) return null;
  const criteria = Array.isArray(value) && value.length
    ? value.map((item) => ({
      criterion: typeof item?.criterion === "string" ? item.criterion.trim() : "",
      maxPoints: Number(item?.maxPoints),
    }))
    : [{ criterion: "Overall quality", maxPoints: maxScore }];
  if (criteria.length > 10
      || criteria.some((item) => !item.criterion || item.criterion.length > 120
        || !Number.isInteger(item.maxPoints) || item.maxPoints < 1)
      || criteria.reduce((sum, item) => sum + item.maxPoints, 0) !== maxScore) {
    return null;
  }
  return criteria;
}

function sumRubricScores(criteria, values, maxScore) {
  if (!Array.isArray(criteria) || !criteria.length || !Array.isArray(values)
      || values.length !== criteria.length) return null;
  const scores = values.map(Number);
  if (scores.some((score, index) => !Number.isInteger(score) || score < 0
      || score > criteria[index].maxPoints)) return null;
  const total = scores.reduce((sum, score) => sum + score, 0);
  return total <= maxScore ? total : null;
}

module.exports = { normalizeRubricCriteria, sumRubricScores };
