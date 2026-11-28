export function getCameraRelativeMovement(keys, yaw, disabled = false) {
  const isDown = (key, alternate) => !disabled && (keys.has(key) || keys.has(alternate));
  const strafe = Number(isDown("d", "arrowright")) - Number(isDown("a", "arrowleft"));
  const forward = Number(isDown("w", "arrowup")) - Number(isDown("s", "arrowdown"));
  const length = Math.hypot(strafe, forward) || 1;
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const rightX = -Math.cos(yaw);
  const rightZ = Math.sin(yaw);

  return {
    x: (forwardX * forward + rightX * strafe) / length,
    z: (forwardZ * forward + rightZ * strafe) / length,
    moving: strafe !== 0 || forward !== 0,
  };
}
