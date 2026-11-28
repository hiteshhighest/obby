import test from "node:test";
import assert from "node:assert/strict";
import { GameManager } from "../src/game/GameManager.js";
import { RoomManager } from "../src/rooms/RoomManager.js";
import { MemoryRoomStore } from "../src/rooms/RoomStore.js";

async function advance(rooms, game, code, now) {
  const updated = await rooms.mutate(code, (room) => {
    const step = game.advanceCountdown(room, now);
    return step ? { value: step } : { changed: false };
  }, now);
  return updated?.value;
}

test("a second manager resumes an interrupted countdown from its stored deadline", async () => {
  const store = new MemoryRoomStore();
  const firstRooms = new RoomManager({ store });
  const secondRooms = new RoomManager({ store });
  const firstGame = new GameManager();
  const recoveredGame = new GameManager();
  const room = await firstRooms.create("host", "Host");

  await firstRooms.mutate(room.code, (current) => {
    firstGame.prepare(current, 1000);
    return { value: true };
  }, 1000);
  assert.deepEqual(await advance(firstRooms, firstGame, room.code, 1000), { type: "tick", count: 3 });

  const persisted = await secondRooms.get(room.code);
  assert.equal(persisted.status, "countdown");
  assert.equal(persisted.countdownEndsAt, 4000);
  assert.equal(persisted.countdownValue, 3);

  assert.deepEqual(await advance(secondRooms, recoveredGame, room.code, 2500), { type: "tick", count: 2 });
  assert.deepEqual(await advance(secondRooms, recoveredGame, room.code, 3500), { type: "tick", count: 1 });
  assert.deepEqual(await advance(secondRooms, recoveredGame, room.code, 4000), { type: "started", startedAt: 4000 });
  const completed = await firstRooms.get(room.code);
  assert.equal(completed.status, "racing");
  assert.equal(completed.startedAt, 4000);
  assert.equal(completed.countdownEndsAt, null);
});

test("concurrent countdown workers emit one tick and start the race once", async () => {
  const store = new MemoryRoomStore();
  const firstRooms = new RoomManager({ store });
  const secondRooms = new RoomManager({ store });
  const firstGame = new GameManager();
  const secondGame = new GameManager();
  const room = await firstRooms.create("host", "Host");

  await firstRooms.mutate(room.code, (current) => {
    firstGame.prepare(current, 10_000);
    return { value: true };
  }, 10_000);

  const ticks = await Promise.all([
    advance(firstRooms, firstGame, room.code, 11_000),
    advance(secondRooms, secondGame, room.code, 11_000),
  ]);
  assert.equal(ticks.filter((step) => step?.type === "tick").length, 1);
  assert.equal((await secondRooms.get(room.code)).countdownValue, 2);

  const starts = await Promise.all([
    advance(firstRooms, firstGame, room.code, 13_000),
    advance(secondRooms, secondGame, room.code, 13_000),
  ]);
  assert.equal(starts.filter((step) => step?.type === "started").length, 1);
  const finalRoom = await firstRooms.get(room.code);
  assert.equal(finalRoom.status, "racing");
  assert.equal(finalRoom.startedAt, 13_000);
});

test("concurrent host start requests create only one countdown deadline", async () => {
  const store = new MemoryRoomStore();
  const firstRooms = new RoomManager({ store });
  const secondRooms = new RoomManager({ store });
  const firstGame = new GameManager();
  const secondGame = new GameManager();
  const room = await firstRooms.create("host", "Host");

  const requestStart = (rooms, game, now) => rooms.mutate(room.code, (current) => {
    if (!["lobby", "ended"].includes(current.status)) return { changed: false, value: false };
    game.prepare(current, now);
    return { value: true };
  }, now);
  const results = await Promise.all([
    requestStart(firstRooms, firstGame, 20_000),
    requestStart(secondRooms, secondGame, 20_000),
  ]);

  assert.equal(results.filter((result) => result?.value === true).length, 1);
  const stored = await firstRooms.get(room.code);
  assert.equal(stored.status, "countdown");
  assert.equal(stored.countdownEndsAt, 23_000);
});
