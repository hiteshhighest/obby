import * as THREE from "three";

function makeLabel(name, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.fillStyle = "rgba(22, 51, 72, .78)";
  context.beginPath();
  context.roundRect(32, 18, 448, 92, 24);
  context.fill();
  context.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
  context.beginPath();
  context.arc(72, 64, 13, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#ffffff";
  context.font = "600 38px Arial";
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(name.slice(0, 18), 102, 65, 340);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(2.5, 0.62, 1);
  sprite.position.y = 2.2;
  return sprite;
}

export function createCharacter(name, color = 0xff7558, { showName = true } = {}) {
  const group = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color, roughness: 0.62, flatShading: true });
  const trim = new THREE.MeshStandardMaterial({ color: 0xf8f2dc, roughness: 0.68, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x28445d, roughness: 0.76, flatShading: true });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffd06e, roughness: 0.58, flatShading: true });
  const glass = new THREE.MeshStandardMaterial({ color: 0x68d5dc, roughness: 0.3, metalness: 0.18, flatShading: true });
  const face = new THREE.MeshStandardMaterial({ color: 0xf3c6a0, roughness: 0.82, flatShading: true });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.43, 3, 7), suit);
  group.userData.torso = torso;
  torso.position.y = 0.96;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.29, 1), face);
  head.position.y = 1.62;
  head.castShadow = true;
  group.add(head);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.31, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.43), trim);
  helmet.position.set(0, 1.75, -0.015);
  helmet.castShadow = true;
  group.add(helmet);

  const goggleBand = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.075, 0.09), dark);
  goggleBand.position.set(0, 1.79, 0.238);
  group.add(goggleBand);
  for (const side of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 10), gold);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(side * 0.12, 1.79, 0.3);
    group.add(lens);
    const glassLens = new THREE.Mesh(new THREE.CircleGeometry(0.064, 10), glass);
    glassLens.position.set(side * 0.12, 1.79, 0.322);
    group.add(glassLens);

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x253d52, roughness: 0.48 }),
    );
    eye.position.set(side * 0.105, 1.615, 0.265);
    group.add(eye);
    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    glint.position.set(side * 0.105 - 0.012, 1.632, 0.305);
    group.add(glint);
  }

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.035, 7, 5), face);
  nose.position.set(0, 1.545, 0.285);
  group.add(nose);
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.06, 1.49, 0.277),
    new THREE.Vector3(0, 1.465, 0.294),
    new THREE.Vector3(0.06, 1.49, 0.277),
  ]);
  const smile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 8, 0.009, 5, false), dark);
  group.add(smile);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.085, 6, 10), gold);
  collar.position.y = 1.37;
  group.add(collar);

  const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.43, 0.025), trim);
  zipper.position.set(0, 0.96, 0.315);
  group.add(zipper);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.105, 7), gold);
  badge.position.set(0.19, 1.08, 0.3);
  group.add(badge);
  const badgeCore = new THREE.Mesh(new THREE.CircleGeometry(0.06, 6), glass);
  badgeCore.position.set(0.19, 1.08, 0.307);
  group.add(badgeCore);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.1, 0.35), dark);
  belt.position.set(0, 0.59, 0);
  group.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.025), gold);
  buckle.position.set(0, 0.59, 0.19);
  group.add(buckle);

  const limbs = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), suit);
    shoulder.position.set(side * 0.36, 1.18, 0);
    shoulder.castShadow = true;
    group.add(shoulder);

    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.38, 1.15, 0);
    armPivot.rotation.z = side * -0.1;
    group.add(armPivot);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.29, 2, 6), suit);
    arm.position.y = -0.17;
    arm.castShadow = true;
    armPivot.add(arm);
    const glove = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1), trim);
    glove.position.set(0, -0.35, 0.025);
    glove.castShadow = true;
    armPivot.add(glove);

    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.17, 0.62, 0);
    group.add(legPivot);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.25, 2, 6), dark);
    leg.position.y = -0.18;
    leg.castShadow = true;
    legPivot.add(leg);
    const boot = new THREE.Mesh(
      new THREE.BoxGeometry(0.31, 0.2, 0.46),
      new THREE.MeshStandardMaterial({ color: 0xf17b5d, roughness: 0.7, flatShading: true }),
    );
    boot.position.set(0, -0.52, 0.075);
    boot.castShadow = true;
    legPivot.add(boot);
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.045, 0.47),
      dark,
    );
    sole.position.set(0, -0.598, 0.075);
    legPivot.add(sole);
    limbs.push({ armPivot, legPivot, side });
  }

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.24), dark);
  pack.position.set(0, 1.03, -0.32);
  pack.castShadow = true;
  group.add(pack);
  const packTop = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.28), gold);
  packTop.position.set(0, 1.32, -0.31);
  group.add(packTop);
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.49, 0.045), gold);
    strap.position.set(side * 0.19, 0.99, -0.15);
    strap.rotation.z = side * 0.16;
    group.add(strap);
  }
  if (showName) group.add(makeLabel(name, color));
  group.userData.limbs = limbs;
  group.userData.torsoBaseY = 0.96;
  return group;
}

export const PLAYER_COLLIDER_HALF_HEIGHT = 0.86;

export function getCharacterRenderPosition(position) {
  return new THREE.Vector3(
    position.x,
    position.y - PLAYER_COLLIDER_HALF_HEIGHT,
    position.z,
  );
}

export function placeCharacterAtPhysicsCenter(group, position) {
  group.position.copy(getCharacterRenderPosition(position));
}

export function animateCharacter(group, { moving, airborne, elapsed, speed = 1 }) {
  const limbs = group.userData.limbs;
  const stride = moving && !airborne ? Math.sin(elapsed * 12 * speed) : 0;
  for (const { armPivot, legPivot, side } of limbs) {
    armPivot.rotation.x = airborne ? -0.8 : stride * 0.48 * side;
    legPivot.rotation.x = airborne ? 0.45 : stride * -0.58 * side;
  }
  group.userData.torso.position.y = group.userData.torsoBaseY
    + (airborne ? Math.sin(elapsed * 8) * 0.018 : Math.abs(stride) * 0.018);
  group.rotation.z = moving ? Math.sin(elapsed * 6) * 0.025 : 0;
}
