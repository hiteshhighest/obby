import * as THREE from "three";
import { createPhysics } from "./Physics.js";
import { buildWorld } from "./World.js";
import { animateCharacter, createCharacter, placeCharacterAtPhysicsCenter } from "./Player.js";
import { FollowCamera } from "./Camera.js";
import { Checkpoints } from "./Checkpoints.js";
import { RemotePlayer } from "../multiplayer/RemotePlayer.js";
import { HUD } from "../ui/HUD.js";
import { getCameraRelativeMovement } from "./controls.js";
import { DIFFICULTIES, normalizeDifficulty } from "./difficulty.js";

export class Game {
  constructor() {
    this.root = document.querySelector("#game-root");
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.1, 360);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.root.append(this.renderer.domElement);

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.mode = "menu";
    this.keys = new Set();
    this.physicsStep = 1 / 60;
    this.physicsAccumulator = 0;
    this.remotes = new Map();
    this.network = null;
    this.playerColor = 0xff7558;
    this.playerName = "Sky Runner";
    this.localId = null;
    this.grounded = true;
    this.verticalVelocity = 0;
    this.difficulty = "moderate";
    this.difficultySettings = DIFFICULTIES.moderate;
    this.positionSendTime = 0;
    this.respawnPending = false;
    this.raceStartedAt = 0;
    this.cameraShake = true;
    this.hud = new HUD();
    this.checkpoints = new Checkpoints((point) => this.hud.setCheckpoint(point.label));

    this.ready = this.initialize();
    this.bindInput();
    window.addEventListener("resize", () => this.resize());
  }

  async initialize() {
    this.physics = await createPhysics();
    this.world = buildWorld(this.scene, this.physics);
    this.cameraFollow = new FollowCamera(this.camera, this.scene);
    this.cameraFollow.obstacles = [];
    this.scene.traverse((object) => {
      if (object.isMesh && object.geometry?.type === "BoxGeometry") this.cameraFollow.obstacles.push(object);
    });
    this.applySettings({
      difficulty: document.querySelector("#difficulty-mode").value,
      sensitivity: Number(document.querySelector("#sensitivity").value),
      fieldOfView: Number(document.querySelector("#field-of-view").value),
      invertLook: document.querySelector("#invert-look").checked,
      cameraShake: document.querySelector("#camera-shake").checked,
    });
    this.playerMesh = createCharacter(this.playerName, this.playerColor, { showName: false });
    this.scene.add(this.playerMesh);
    this.setPosition({ x: 0, y: 0.86, z: 0 });
    this.grounded = true;
    this.camera.position.set(9, 7, -13);
    this.camera.lookAt(0, 3, 42);
    document.querySelector("#loading-screen").classList.add("is-ready");
    setTimeout(() => document.querySelector("#loading-screen").classList.add("hidden"), 400);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  bindInput() {
    window.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement) return;
      const key = event.key.toLowerCase();
      this.keys.add(key);
      if (key === " " || key.startsWith("arrow")) event.preventDefault();
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
    this.renderer.domElement.addEventListener("click", () => {
      if (this.mode === "race" && document.pointerLockElement !== this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock?.();
      }
    });
    window.addEventListener("mousemove", (event) => {
      if (document.pointerLockElement === this.renderer.domElement && this.mode === "race") {
        this.cameraFollow?.look(event.movementX, event.movementY);
      }
    });
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement !== this.renderer.domElement && this.mode === "race") this.pause();
    });
    document.querySelector("#sensitivity").addEventListener("input", (event) => {
      this.cameraFollow?.setSensitivity(Number(event.target.value));
    });
    window.addEventListener("skyrush:settings", (event) => this.applySettings(event.detail));
  }

  applySettings(settings) {
    if (!settings) return;
    this.setDifficulty(settings.difficulty);
    this.cameraShake = Boolean(settings.cameraShake);
    if (this.cameraFollow) {
      this.cameraFollow.setSensitivity(Number(settings.sensitivity));
      this.cameraFollow.invertY = Boolean(settings.invertLook);
    }
    if (Number.isFinite(Number(settings.fieldOfView))) {
      this.camera.fov = Number(settings.fieldOfView);
      this.camera.updateProjectionMatrix();
    }
  }

  setDifficulty(value) {
    this.difficulty = normalizeDifficulty(value);
    this.difficultySettings = DIFFICULTIES[this.difficulty];
    document.querySelector("#hud-difficulty").textContent = this.difficultySettings.label.toUpperCase();
    this.world?.obstacles.setDifficulty(this.difficulty);
  }

  setNetwork(network) {
    this.network = network;
  }

  setLocalPlayer(player) {
    this.localId = player.id;
    this.playerName = player.name;
    this.playerColor = Number(player.color);
    this.scene.remove(this.playerMesh);
    this.playerMesh = createCharacter(this.playerName, this.playerColor, { showName: false });
    this.scene.add(this.playerMesh);
    this.hud.show(this.playerName, this.localId);
  }

  setPosition(position) {
    this.physics.playerBody.setTranslation(position, true);
    placeCharacterAtPhysicsCenter(this.playerMesh, position);
    this.verticalVelocity = 0;
    this.grounded = true;
    this.respawnPending = false;
    this.physicsAccumulator = 0;
    this.keys.clear();
  }

  enterLobby(player) {
    if (player) this.setLocalPlayer(player);
    this.mode = "lobby";
    this.hud.hide();
    document.exitPointerLock?.();
    this.cameraFollow.yaw = 0;
    this.cameraFollow.pitch = 0.26;
  }

  beginRace(data) {
    this.mode = "race";
    this.setDifficulty(data.difficulty);
    this.checkpoints.reset();
    const self = data.players.find((player) => player.id === this.localId);
    if (self) this.setLocalPlayer(self);
    this.hud.show(this.playerName, this.localId);
    this.setPosition(self?.position ?? { x: 0, y: 0.86, z: 0 });
    if (self?.airborne) {
      this.grounded = false;
      this.verticalVelocity = -0.5;
    }
    this.checkpoints.current = self?.checkpoint ?? 0;
    this.hud.setCheckpoint(this.checkpoints.label);
    for (const remote of this.remotes.values()) remote.destroy();
    this.remotes.clear();
    for (const player of data.players) {
      if (player.id !== this.localId) this.remotes.set(player.id, new RemotePlayer(this.scene, player));
    }
    this.raceStartedAt = data.startedAt ?? Date.now();
    this.lastRaceBoard = data.leaderboard ?? [{
      id: this.localId,
      name: this.playerName,
      color: this.playerColor,
      progress: self?.progress ?? 0,
    }];
    this.hud.updateLeaderboard(this.lastRaceBoard);
    if (self?.finished) {
      this.mode = "finished";
      this.hud.showResults(this.lastRaceBoard);
    }
  }

  syncRoomPlayers(room) {
    if (!["race", "paused", "finished"].includes(this.mode)) return;
    const players = new Map(room.players.map((player) => [player.id, player]));
    for (const [id, remote] of this.remotes) {
      if (!players.has(id)) {
        remote.destroy();
        this.remotes.delete(id);
      }
    }
    for (const player of players.values()) {
      if (player.id === this.localId) continue;
      if (!this.remotes.has(player.id)) {
        this.remotes.set(player.id, new RemotePlayer(this.scene, player));
      }
    }
  }

  onPlayerResumed({ previousId, player }) {
    const remote = this.remotes.get(previousId);
    if (remote) {
      remote.destroy();
      this.remotes.delete(previousId);
    }
    if (player.id !== this.localId) {
      this.remotes.set(player.id, new RemotePlayer(this.scene, player));
    }
  }

  applyRemoteState(state) {
    let remote = this.remotes.get(state.id);
    if (!remote && state.id !== this.localId) {
      remote = new RemotePlayer(this.scene, { ...state, name: "Runner", color: 0x4c9bd4 });
      this.remotes.set(state.id, remote);
    }
    remote?.updateState(state);
  }

  updateLeaderboard(players) {
    this.lastRaceBoard = players;
    this.hud.updateLeaderboard(players);
    if (!document.querySelector("#result-panel").classList.contains("hidden")) this.hud.showResults(players);
  }

  onCheckpoint(data) {
    this.checkpoints.current = data.index;
    this.hud.setCheckpoint(this.checkpoints.label);
  }

  onRespawn(data) {
    this.setPosition(data.position);
    this.checkpoints.current = data.checkpointIndex;
    this.hud.toastMessage("Back at your last beacon");
  }

  onFinish(data) {
    this.updateLeaderboard(data.leaderboard);
    if (data.player.id === this.localId) {
      this.mode = "finished";
      document.exitPointerLock?.();
      this.hud.showResults(data.leaderboard);
    } else {
      this.hud.toastMessage(`${data.player.name} reached the flag!`);
    }
  }

  showCountdown(count) {
    this.hud.setCountdown(count);
  }

  pause() {
    if (this.mode !== "race") return;
    this.mode = "paused";
    this.keys.clear();
    document.exitPointerLock?.();
    document.querySelector("#pause-panel").classList.remove("hidden");
  }

  resume() {
    if (this.mode !== "paused") return;
    this.mode = "race";
    document.querySelector("#pause-panel").classList.add("hidden");
    this.renderer.domElement.requestPointerLock?.();
  }

  returnToLobby() {
    this.mode = "lobby";
    this.keys.clear();
    this.hud.hide();
    document.querySelector("#pause-panel").classList.add("hidden");
    document.querySelector("#result-panel").classList.add("hidden");
    document.exitPointerLock?.();
  }

  frame() {
    if (!this.physics) return;
    const delta = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += delta;
    const obstacleTime = this.mode === "race"
      ? Math.max(0, (Date.now() - this.raceStartedAt) / 1000)
      : this.elapsed;
    this.world.update(this.elapsed, delta, obstacleTime);

    if (this.mode === "race") this.updatePlayer(delta);
    if (this.mode === "menu" || this.mode === "lobby") {
      const focus = this.mode === "menu" ? new THREE.Vector3(0, 3.2, 45) : new THREE.Vector3(0, 4, 36);
      const orbit = this.mode === "menu" ? 0.06 : 0.025;
      this.camera.position.x = Math.sin(this.elapsed * orbit) * 13;
      this.camera.position.y = 7 + Math.sin(this.elapsed * 0.24) * 0.7;
      this.camera.position.z = focus.z - 23;
      this.camera.lookAt(focus);
    } else {
      const translation = this.physics.playerBody.translation();
      const position = { x: translation.x, y: translation.y, z: translation.z };
      placeCharacterAtPhysicsCenter(this.playerMesh, position);
      this.cameraFollow.update(position, delta);
      if (this.cameraShake && this.mode === "race" && this.grounded) {
        const moving = this.keys.has("w") || this.keys.has("a") || this.keys.has("s") || this.keys.has("d");
        if (moving) this.camera.position.y += Math.sin(this.elapsed * 12) * 0.018;
      }
      if (this.mode === "race") {
        const elapsed = Math.max(0, (Date.now() - this.raceStartedAt) / 1000);
        this.hud.setTime(elapsed);
      }
    }

    for (const remote of this.remotes.values()) remote.update(delta, this.elapsed);
    animateCharacter(this.playerMesh, {
      moving: this.mode === "race" && (this.keys.has("w") || this.keys.has("a") || this.keys.has("s") || this.keys.has("d")),
      airborne: !this.grounded,
      elapsed: this.elapsed,
      speed: this.keys.has("shift") ? 1.4 : 1,
    });
    this.renderer.render(this.scene, this.camera);
  }

  updatePlayer(delta) {
    const movement = getCameraRelativeMovement(this.keys, this.cameraFollow.yaw, this.respawnPending);
    const speed = this.keys.has("shift")
      ? this.difficultySettings.sprintSpeed
      : this.difficultySettings.moveSpeed;
    this.physicsAccumulator += delta;
    let steps = 0;
    while (this.physicsAccumulator >= this.physicsStep && steps < 4) {
      const step = this.physicsStep;
      if (!this.respawnPending && (this.keys.has(" ") || this.keys.has("space")) && this.grounded) {
        this.verticalVelocity = this.difficultySettings.jumpVelocity;
        this.grounded = false;
      }
      this.verticalVelocity = Math.max(
        -30,
        this.verticalVelocity - this.difficultySettings.gravity * step,
      );
      this.physics.controller.computeColliderMovement(this.physics.playerCollider, {
        x: movement.x * speed * step,
        y: this.verticalVelocity * step,
        z: movement.z * speed * step,
      });
      const actual = this.physics.controller.computedMovement();
      const current = this.physics.playerBody.translation();
      this.physics.playerBody.setNextKinematicTranslation({
        x: current.x + actual.x,
        y: current.y + actual.y,
        z: current.z + actual.z,
      });
      this.physics.step();
      this.grounded = this.physics.controller.computedGrounded();
      if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = 0;
      this.physicsAccumulator -= step;
      steps += 1;
    }

    const position = this.physics.playerBody.translation();
    if (movement.moving) {
      const direction = Math.atan2(movement.x, movement.z);
      this.playerMesh.rotation.y += THREE.MathUtils.euclideanModulo(direction - this.playerMesh.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
    }
    if (this.elapsed - this.positionSendTime >= 0.1) {
      this.positionSendTime = this.elapsed;
      this.network?.sendPosition({
        x: position.x,
        y: position.y,
        z: position.z,
        airborne: !this.grounded,
      });
    }
    if (position.y < -12 && !this.respawnPending) {
      this.respawnPending = true;
      this.network?.requestRespawn();
    }
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
  }
}
