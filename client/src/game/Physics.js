import RAPIER from "@dimforge/rapier3d-compat";

export async function createPhysics() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const timeStep = 1 / 60;
  world.timestep = timeStep;

  function addBox(position, size, { fixed = true, friction = 0.8, restitution = 0 } = {}) {
    const bodyDesc = fixed
      ? RAPIER.RigidBodyDesc.fixed()
      : RAPIER.RigidBodyDesc.kinematicPositionBased();
    bodyDesc.setTranslation(position.x, position.y, position.z);
    const body = world.createRigidBody(bodyDesc);
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
        .setFriction(friction)
        .setRestitution(restitution),
      body,
    );
    return { body, collider };
  }

  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 1, 0),
  );
  const playerCollider = world.createCollider(
    RAPIER.ColliderDesc.capsule(0.52, 0.34).setFriction(0),
    playerBody,
  );
  const controller = world.createCharacterController(0.06);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setMaxSlopeClimbAngle(Math.PI / 4);
  controller.setMinSlopeSlideAngle(Math.PI / 3);
  controller.enableAutostep(0.38, 0.22, true);
  controller.enableSnapToGround(0.2);
  controller.setApplyImpulsesToDynamicBodies(true);

  return {
    world,
    playerBody,
    playerCollider,
    controller,
    addBox,
    step() {
      world.timestep = timeStep;
      world.step();
    },
  };
}
