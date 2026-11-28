import * as THREE from "three";
import {
  animateCharacter,
  createCharacter,
  getCharacterRenderPosition,
  placeCharacterAtPhysicsCenter,
} from "../game/Player.js";

export class RemotePlayer {
  constructor(scene, player) {
    this.scene = scene;
    this.id = player.id;
    this.name = player.name;
    this.color = player.color;
    this.group = createCharacter(player.name, player.color);
    this.target = new THREE.Vector3();
    placeCharacterAtPhysicsCenter(this.group, player.position ?? { x: 0, y: 0.86, z: 0 });
    this.target.copy(this.group.position);
    this.lastPosition = this.target.clone();
    this.airborne = false;
    this.scene.add(this.group);
  }

  updateState(state) {
    this.target.copy(getCharacterRenderPosition(state.position));
    this.airborne = Boolean(state.airborne);
    if (state.finished !== undefined) this.finished = state.finished;
  }

  update(delta, elapsed) {
    const previous = this.group.position.clone();
    this.group.position.lerp(this.target, 1 - Math.exp(-12 * delta));
    const moved = previous.distanceToSquared(this.group.position) > 0.0001;
    const direction = this.target.clone().sub(previous);
    if (moved && direction.lengthSq() > 0.001) {
      this.group.rotation.y = Math.atan2(direction.x, direction.z);
    }
    animateCharacter(this.group, { moving: moved, airborne: this.airborne, elapsed, speed: 1 });
    this.lastPosition.copy(this.group.position);
  }

  destroy() {
    this.scene.remove(this.group);
    this.group.traverse((object) => {
      if (object.isSprite) object.material.map?.dispose();
      if (object.isMesh) object.geometry.dispose();
    });
  }
}
