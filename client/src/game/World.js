import * as THREE from "three";
import { buildObstacles } from "./Obstacles.js";

function addCloud(scene, x, y, z, scale) {
  const cloud = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0xf6ffff,
    roughness: 1,
    transparent: true,
    opacity: 0.78,
    flatShading: true,
  });
  const puffs = [
    [-1.2, 0, 0, 1.15],
    [0, 0.28, 0, 1.5],
    [1.25, 0.05, 0, 1.05],
    [0.55, -0.2, 0.55, 0.9],
  ];
  for (const [px, py, pz, radius] of puffs) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 1), material);
    puff.position.set(px, py, pz);
    cloud.add(puff);
  }
  cloud.position.set(x, y, z);
  cloud.scale.setScalar(scale);
  scene.add(cloud);
  return cloud;
}

export function buildWorld(scene, physics) {
  scene.background = new THREE.Color(0xb9e8f3);
  scene.fog = new THREE.Fog(0xb9e8f3, 90, 320);

  const hemisphere = new THREE.HemisphereLight(0xf4ffff, 0x68877a, 2.1);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xfff0ce, 3.2);
  sun.position.set(-25, 45, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -38;
  sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 45;
  sun.shadow.camera.bottom = -24;
  sun.shadow.bias = -0.00015;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xd1f5ff, 1.3);
  fill.position.set(30, 18, 30);
  scene.add(fill);

  const clouds = [];
  for (let index = 0; index < 32; index += 1) {
    const z = -14 + index * 8.3;
    clouds.push(addCloud(scene, (index % 2 ? 1 : -1) * (12 + (index % 4) * 3), 0.4 + (index % 5) * 1.15, z, 0.85 + (index % 3) * 0.2));
  }
  for (let index = 0; index < 28; index += 1) {
    const shard = new THREE.Mesh(
      new THREE.ConeGeometry(1.7 + (index % 3) * 0.5, 4 + (index % 4), 5),
      new THREE.MeshStandardMaterial({ color: index % 2 ? 0x91cbbb : 0x82abc0, flatShading: true, roughness: 1 }),
    );
    shard.position.set((index % 2 ? 1 : -1) * (16 + (index % 3) * 4), -2 - (index % 4), 10 + index * 9);
    shard.rotation.z = Math.PI;
    shard.rotation.y = index * 1.7;
    scene.add(shard);
  }

  const obstacles = buildObstacles(scene, physics);
  return {
    obstacles,
    update(elapsed, delta, obstacleTime = elapsed) {
      obstacles.update(obstacleTime, delta);
      clouds.forEach((cloud, index) => {
        cloud.position.x += Math.sin(elapsed * 0.1 + index) * delta * 0.12;
      });
    },
  };
}
