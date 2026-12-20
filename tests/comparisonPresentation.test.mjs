import test from "node:test";
import assert from "node:assert/strict";
import { identifyOpportunities } from "../services/comparison.ts";

test("empty live comparisons do not produce seeded opportunities", () => {
  assert.deepEqual(identifyOpportunities([]), []);
});

test("seeded opportunities require explicit demo mode", () => {
  assert.ok(identifyOpportunities([], true).length > 0);
});

test("risk-based suggestions remain available when data supports them", () => {
  const countries = [
    { country: "A", riskLevel: "Low", insights: [{}] },
    { country: "B", riskLevel: "High", insights: [{}] },
  ];
  const result = identifyOpportunities(countries);
  assert.equal(result.length, 1);
  assert.equal(result[0].countries, "A & B");
});
