import test from "node:test";
import assert from "node:assert/strict";
import { DIFFICULTIES, normalizeDifficulty } from "../src/game/difficulty.js";

test("all difficulty modes have distinct movement and obstacle tuning", () => {
  assert.deepEqual(Object.keys(DIFFICULTIES), ["easy", "moderate", "hard"]);
  assert.ok(DIFFICULTIES.easy.jumpVelocity > DIFFICULTIES.moderate.jumpVelocity);
  assert.ok(DIFFICULTIES.moderate.jumpVelocity > DIFFICULTIES.hard.jumpVelocity);
  assert.ok(DIFFICULTIES.easy.spinnerSpeed < DIFFICULTIES.hard.spinnerSpeed);
  assert.ok(DIFFICULTIES.easy.vanishVisible > DIFFICULTIES.hard.vanishVisible);
});

test("invalid difficulty values fall back to Moderate", () => {
  assert.equal(normalizeDifficulty("extreme"), "moderate");
  assert.equal(normalizeDifficulty("easy"), "easy");
});
