import * as THREE from "three";
import { coursePlatforms } from "./course.js";
import { DIFFICULTIES, normalizeDifficulty } from "./difficulty.js";

const palette = {
  start: 0x58cbb5,
  solid: 0xffc96a,
  bridge: 0x63c8d8,
  moving: 0xff8a68,
  checkpoint: 0x65d4b5,
  spinner: 0x9a8bdf,
  vanish: 0xff9f75,
  finish: 0xff785c,
};

function platformMaterial(color, emissive = 0x000000) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.76,
    metalness: 0.02,
    emissive,
    emissiveIntensity: 0.12,
    flatShading: true,
  });
}

export function buildObstacles(scene, physics) {
  const animated = [];
  let settings = DIFFICULTIES.moderate;
  const spinnerGeometry = new THREE.BoxGeometry(4.5, 0.3, 0.42);

  for (const [index, item] of coursePlatforms.entries()) {
    const color = palette[item.type] ?? palette.solid;
    const group = new THREE.Group();
    group.position.set(item.x, item.top, item.z);

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(item.width, 0.7, item.depth),
      platformMaterial(color, item.type === "checkpoint" ? color : 0x000000),
    );
    deck.position.y = -0.35;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(item.width + 0.12, 0.12, item.depth + 0.12),
      new THREE.MeshStandardMaterial({ color: 0xf6f2dd, roughness: 0.86, flatShading: true }),
    );
    edge.position.y = -0.72;
    group.add(edge);

    if (item.type !== "bridge" && item.type !== "vanish") {
      const island = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(item.width, item.depth) * 0.43, 3.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x688f7d, roughness: 1, flatShading: true }),
      );
      island.position.y = -2.35;
      island.rotation.y = Math.PI / 6;
      island.castShadow = true;
      group.add(island);
    }

    scene.add(group);
    const bodyInfo = physics.addBox(
      { x: item.x, y: item.top - 0.35, z: item.z },
      { x: item.width, y: 0.7, z: item.depth },
      { fixed: item.type !== "moving", friction: 0.85 },
    );

    const record = { item, group, deck, body: bodyInfo.body, collider: bodyInfo.collider };
    if (item.type === "moving") {
      record.phase = index * 0.9;
      animated.push(record);
    } else if (item.type === "vanish") {
      record.phase = index * 1.37;
      record.collider.setEnabled(true);
      animated.push(record);
    }

    if (item.type === "checkpoint") {
      const beacon = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.05, 0.1, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0xd8fff4, emissive: 0x55d7b4, emissiveIntensity: 1.4 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.05;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.12, 1.5, 6),
        new THREE.MeshStandardMaterial({ color: 0xf2f5df, flatShading: true }),
      );
      stem.position.y = 0.45;
      beacon.add(ring, stem);
      beacon.position.set(item.x, item.top, item.z);
      scene.add(beacon);
      animated.push({ item, group: beacon, beacon: true });
    }

    if (item.type === "spinner") {
      const beam = new THREE.Mesh(
        spinnerGeometry,
        new THREE.MeshStandardMaterial({ color: 0x483e82, roughness: 0.45, flatShading: true }),
      );
      beam.position.y = 0.68;
      beam.castShadow = true;
      group.add(beam);
      const spinnerInfo = physics.addBox(
        { x: item.x, y: item.top + 0.33, z: item.z },
        { x: 4.5, y: 0.3, z: 0.42 },
        { fixed: false, friction: 0.35 },
      );
      animated.push({ item, group, beam, body: spinnerInfo.body, spinner: true, phase: index });
    }

    if (item.type === "finish") {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.09, 4.3, 7),
        new THREE.MeshStandardMaterial({ color: 0xfaf5e9, roughness: 0.7, flatShading: true }),
      );
      pole.position.set(1.8, 2.15, 2.2);
      pole.castShadow = true;
      group.add(pole);
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(1.6, 0.92),
        new THREE.MeshStandardMaterial({ color: 0xff7558, side: THREE.DoubleSide, roughness: 0.9 }),
      );
      flag.position.set(2.55, 3.35, 2.2);
      flag.castShadow = true;
      group.add(flag);
      const pennant = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0xffd36b, flatShading: true }),
      );
      pennant.position.set(1.8, 4.4, 2.2);
      group.add(pennant);
    }
  }

  return {
    setDifficulty(value) {
      settings = DIFFICULTIES[normalizeDifficulty(value)];
    },
    update(elapsed, delta) {
      for (const entry of animated) {
        const { item } = entry;
        if (entry.beacon) {
          entry.group.children[0].rotation.z = elapsed * 0.7;
          entry.group.children[0].position.y = 1.05 + Math.sin(elapsed * 2.2) * 0.08;
        } else if (item.type === "moving") {
          const x = item.x + Math.sin(elapsed * settings.movingSpeed + entry.phase) * item.travel;
          entry.group.position.x = x;
          entry.body.setNextKinematicTranslation({ x, y: item.top - 0.35, z: item.z });
        } else if (item.type === "vanish") {
          const cycle = (elapsed + entry.phase) % settings.vanishCycle;
          const visible = cycle < settings.vanishVisible;
          entry.group.visible = visible;
          entry.collider.setEnabled(visible);
          if (!visible) entry.group.position.y = item.top - 0.7;
          else {
            const warningStart = settings.vanishVisible - 0.5;
            entry.group.position.y = item.top + (cycle > warningStart ? (cycle - warningStart) * -1.4 : 0);
          }
        } else if (entry.spinner) {
          const angle = elapsed * 1.5 * settings.spinnerSpeed + entry.phase;
          entry.beam.rotation.y = angle;
          entry.body.setNextKinematicRotation({
            x: 0,
            y: Math.sin(angle / 2),
            z: 0,
            w: Math.cos(angle / 2),
          });
        }
      }
    },
  };
}
