import test from "node:test";
import assert from "node:assert/strict";
import {
  getCharacterRenderPosition,
  PLAYER_COLLIDER_HALF_HEIGHT,
} from "../src/game/Player.js";

test("rendered boot soles sit on the platform when the physics capsule is grounded", () => {
  const platformTop = 4.9;
  const physicsCenter = { x: 2, y: platformTop + PLAYER_COLLIDER_HALF_HEIGHT, z: 7 };
  const renderPosition = getCharacterRenderPosition(physicsCenter);
  const bootSoleBottom = renderPosition.y;

  assert.deepEqual(renderPosition.toArray(), [2, platformTop, 7]);
  assert.equal(bootSoleBottom, platformTop);
});
