import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { getCameraRelativeMovement } from "../src/game/controls.js";

function projectHorizontalMovementOnScreenX(movement, yaw) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-Math.sin(yaw) * 10, 4, -Math.cos(yaw) * 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return new THREE.Vector3(movement.x, 0, movement.z)
    .applyQuaternion(camera.quaternion.clone().invert())
    .x;
}

test("A moves left and D moves right from the forward-facing third-person camera", () => {
  const left = getCameraRelativeMovement(new Set(["a"]), 0);
  const right = getCameraRelativeMovement(new Set(["d"]), 0);

  assert.deepEqual([left.x, left.z], [1, 0]);
  assert.deepEqual([right.x, right.z], [-1, 0]);
  assert.ok(projectHorizontalMovementOnScreenX(left, 0) < 0);
  assert.ok(projectHorizontalMovementOnScreenX(right, 0) > 0);
});

test("left and right remain camera-relative after turning", () => {
  const left = getCameraRelativeMovement(new Set(["a"]), Math.PI / 2);
  const right = getCameraRelativeMovement(new Set(["d"]), Math.PI / 2);

  assert.ok(left.z < -0.99);
  assert.ok(right.z > 0.99);
  assert.ok(projectHorizontalMovementOnScreenX(left, Math.PI / 2) < 0);
  assert.ok(projectHorizontalMovementOnScreenX(right, Math.PI / 2) > 0);
});

test("diagonal movement is normalized and disabled movement stays still", () => {
  const diagonal = getCameraRelativeMovement(new Set(["w", "d"]), 0);
  const disabled = getCameraRelativeMovement(new Set(["w", "d"]), 0, true);

  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-10);
  assert.deepEqual([disabled.x, disabled.z, disabled.moving], [0, 0, false]);
});
