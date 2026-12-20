import test from "node:test";
import assert from "node:assert/strict";
import { compareCountries, identifyOpportunities } from "../services/comparison.ts";

test("empty live comparisons do not produce seeded opportunities", () => {
  assert.deepEqual(identifyOpportunities([]), []);
});

test("empty demo comparisons do not invent trade opportunities", () => {
  assert.deepEqual(identifyOpportunities([]), []);
});

test("risk-based suggestions remain available when data supports them", () => {
  const countries = [
    { country: "A", riskLevel: "Low", insights: [{}] },
    { country: "B", riskLevel: "High", insights: [{}] },
  ];
  const result = identifyOpportunities(countries);
  assert.equal(result.length, 1);
  assert.equal(result[0].countries, "A & B");
  assert.equal(result[0].tradePotential, "Unassessed");
});

test("comparisons use countries in the supplied datasets and omit unspecified locations", () => {
  const rows = compareCountries([
    { id: "1", country: " Kenya " },
    { id: "2", country: "kenya" },
    { id: "3", country: "Uganda" },
    { id: "4", country: "Unspecified" },
  ], []);
  assert.deepEqual(rows.map(row => [row.country, row.datasetCount]), [["Kenya", 2], ["Uganda", 1]]);
  assert.deepEqual(compareCountries([], []), []);
});
