import test from "node:test";
import assert from "node:assert/strict";
import { RoomManager, sanitizeName } from "../src/rooms/RoomManager.js";
import { GameManager } from "../src/game/GameManager.js";

test("room codes are unique, names are sanitized, and lobbies cap at eight", () => {
  const rooms = new RoomManager();
  const first = rooms.create("host", "  Sky\nRunner  ", "hard");
  assert.match(first.code, /^[A-Z2-9]{4}$/);
  assert.equal(first.players.get("host").name, "Sky Runner");
  assert.equal(first.difficulty, "hard");
  assert.equal(rooms.publicState(first).difficulty, "hard");
  assert.equal(rooms.create("other-host", "Other", "nightmare").difficulty, "moderate");
  for (let index = 1; index < 8; index += 1) rooms.join(first.code, `guest-${index}`, `Guest ${index}`);
  assert.throws(() => rooms.join(first.code, "last", "Last"), /full/);
  assert.equal(sanitizeName("<Pilot>"), "<Pilot>");
});

test("only bounded, plausible movement advances checkpoints and a validated finish", () => {
  const rooms = new RoomManager();
  const room = rooms.create("racer", "Racer");
  const manager = new GameManager();
  manager.prepare(room, 1000);
  manager.start(room, 4000);
  const player = room.players.get("racer");

  assert.equal(manager.acceptPosition(room, player, { x: 0, y: 1, z: 30 }, 4100).accepted, false);
  let result;
  for (const [index, z] of [4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 41].entries()) {
    result = manager.acceptPosition(room, player, { x: 0, y: 0.86, z }, 5100 + index * 1000);
    assert.equal(result.accepted, true);
  }
  assert.equal(player.checkpoint, 1);
  assert.equal(manager.acceptPosition(room, player, { x: 0, y: 9, z: 280 }, 16100).accepted, false);
});

test("finish requires each server-tracked checkpoint and records elapsed time", () => {
  const rooms = new RoomManager();
  const room = rooms.create("racer", "Racer");
  const manager = new GameManager();
  manager.prepare(room, 1000);
  manager.start(room, 2000);
  const player = room.players.get("racer");

  const route = [
    [10, 0.86], [20, 0.86], [30, 0.86], [40, 0.86], [41, 0.86],
    [50, 2.01], [60, 2.01], [68, 2.01],
    [78, 3.06], [88, 3.06], [90, 3.06],
    [100, 3.76], [110, 3.76], [112, 3.76],
    [122, 4.06], [132, 4.06], [140, 4.06],
    [150, 5.06], [160, 5.06], [170, 5.06], [180, 5.06], [183, 5.76],
    [193, 5.76], [203, 5.76], [213, 5.76], [216, 6.46],
    [226, 6.46], [236, 6.46], [244, 6.46],
    [254, 7.46], [264, 7.46], [274, 7.46], [280, 8.51],
  ];
  let now = 2000;
  for (const [z, y] of route) {
    now += 1000;
    manager.acceptPosition(room, player, { x: 0, y, z }, now);
  }
  assert.equal(player.checkpoint, 8);
  assert.equal(player.finished, true);
  assert.equal(player.finishTime, route.length);
  assert.equal(manager.leaderboard(room)[0].id, "racer");
});

test("a validated fall respawns at the last server checkpoint", () => {
  const rooms = new RoomManager();
  const room = rooms.create("racer", "Racer");
  const manager = new GameManager();
  manager.prepare(room, 1000);
  manager.start(room, 2000);
  const player = room.players.get("racer");
  player.checkpoint = 2;
  player.position = { x: 0, y: 3.06, z: 68 };
  player.lastAcceptedPosition = { ...player.position };

  const fallen = manager.acceptPosition(room, player, { x: 0, y: -13, z: 68 }, 3000);
  assert.equal(fallen.accepted, true);
  const respawn = manager.respawn(room, player, 3000);
  assert.deepEqual(respawn.position, { x: 0, y: 3.06, z: 68 });
  assert.equal(respawn.checkpointIndex, 2);
});

test("host transfer and room cleanup happen when a player leaves", () => {
  const rooms = new RoomManager();
  const room = rooms.create("host", "Host");
  rooms.join(room.code, "guest", "Guest");
  assert.equal(rooms.remove("host").state.hostId, "guest");
  assert.equal(rooms.remove("guest").state, null);
  assert.equal(rooms.get(room.code), undefined);
});

test("rejoining players receive a colour not already used in the room", () => {
  const rooms = new RoomManager();
  const room = rooms.create("host", "Host");
  rooms.join(room.code, "guest-a", "Guest A");
  rooms.join(room.code, "guest-b", "Guest B");
  rooms.remove("guest-a");
  const replacement = rooms.join(room.code, "guest-c", "Guest C");
  const colors = [...replacement.players.values()].map((player) => player.color);
  assert.equal(new Set(colors).size, colors.length);
});
