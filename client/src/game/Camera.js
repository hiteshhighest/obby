import * as THREE from "three";

export class FollowCamera {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.yaw = 0;
    this.pitch = 0.22;
    this.sensitivity = 0.0026;
    this.invertY = false;
    this.raycaster = new THREE.Raycaster();
    this.obstacles = [];
    this.target = new THREE.Vector3();
    this.offset = new THREE.Vector3();
    this.desired = new THREE.Vector3();
  }

  look(deltaX, deltaY) {
    this.yaw -= deltaX * this.sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + deltaY * this.sensitivity * (this.invertY ? -1 : 1),
      -0.08,
      0.62,
    );
  }

  update(position, delta) {
    this.target.set(position.x, position.y + 0.55, position.z);
    const distance = 6.8;
    const horizontal = Math.cos(this.pitch) * distance;
    this.offset.set(
      -Math.sin(this.yaw) * horizontal,
      1.4 + Math.sin(this.pitch) * distance,
      -Math.cos(this.yaw) * horizontal,
    );
    this.desired.copy(this.target).add(this.offset);
    const candidates = [
      this.desired.clone(),
      this.desired.clone().add(new THREE.Vector3(0, 2.3, 0)),
      this.desired.clone().add(new THREE.Vector3(1.7, 1.8, 0)),
      this.desired.clone().add(new THREE.Vector3(-1.7, 1.8, 0)),
    ];
    let bestHit = null;
    for (const candidate of candidates) {
      const direction = candidate.clone().sub(this.target);
      const distance = direction.length();
      this.raycaster.set(this.target, direction.normalize());
      this.raycaster.far = distance;
      const hits = this.raycaster.intersectObjects(this.obstacles, false);
      if (hits.length === 0) {
        this.desired.copy(candidate);
        bestHit = null;
        break;
      }
      if (!bestHit || hits[0].distance > bestHit.distance) {
        bestHit = { point: hits[0].point.clone(), direction: candidate.clone().sub(this.target).normalize(), distance: hits[0].distance };
      }
    }
    if (bestHit) {
      this.desired.copy(bestHit.point).addScaledVector(bestHit.direction, -0.3);
    }
    const smoothing = 1 - Math.exp(-7 * delta);
    this.camera.position.lerp(this.desired, smoothing);
    this.camera.lookAt(this.target);
  }

  setSensitivity(value) {
    this.sensitivity = 0.0026 * value;
  }
}
