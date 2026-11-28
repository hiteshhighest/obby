import test from "node:test";
import assert from "node:assert/strict";
import { RoomManager } from "../src/rooms/RoomManager.js";
import { RedisRoomStore } from "../src/rooms/RoomStore.js";
import { GameManager } from "../src/game/GameManager.js";

class RedisCommandMock {
  constructor() {
    this.hashes = new Map();
    this.strings = new Map();
    this.sortedSets = new Map();
  }

  async eval(script, keyCount, ...args) {
    const keys = args.slice(0, keyCount);
    const values = args.slice(keyCount);
    const key = keys[0];
    const hash = this.hashes.get(key);
    if (script.startsWith("-- CREATE_ROOM")) {
      if (hash) return 0;
      this.hashes.set(key, { state: values[0], version: "0" });
      this.syncIndexes(null, JSON.parse(values[0]), values[2], Number(values[1]));
      return 1;
    }

    if (script.startsWith("-- COMPARE_AND_SET_ROOM")) {
      if (!hash || Number(hash.version) !== Number(values[0])) return 0;
      const previous = JSON.parse(hash.state);
      if (values[1] === "delete") {
        this.syncIndexes(previous, null, values[3], Number(values[4]));
        this.hashes.delete(key);
        return 1;
      }
      const next = JSON.parse(values[1]);
      this.syncIndexes(previous, next, values[3], Number(values[4]));
      hash.state = values[1];
      hash.version = String(Number(values[0]) + 1);
      return 1;
    }

    throw new Error("Unexpected Redis script.");
  }

  async hmget(key, ...fields) {
    const hash = this.hashes.get(key);
    return fields.map((field) => hash?.[field] ?? null);
  }

  async get(key) {
    return this.strings.get(key) ?? null;
  }

  async zrangebyscore(key, minimum, maximum, _limitKeyword, offset, count) {
    const entries = [...(this.sortedSets.get(key) ?? new Map()).entries()]
      .filter(([, score]) => (minimum === "-inf" || score >= Number(minimum)) && score <= Number(maximum))
      .sort((a, b) => a[1] - b[1])
      .slice(offset, offset + count);
    return entries.map(([member]) => member);
  }

  async zrem(key, member) {
    return this.sortedSets.get(key)?.delete(member) ? 1 : 0;
  }

  syncIndexes(previous, next, tokenPrefix, now) {
    const previousPlayers = new Map(previous?.players ?? []);
    const nextPlayers = new Map(next?.players ?? []);
    for (const [playerId, player] of previousPlayers) {
      const nextPlayer = nextPlayers.get(playerId);
      if (!nextPlayer || nextPlayer.reconnectTokenHash !== player.reconnectTokenHash) {
        this.strings.delete(`${tokenPrefix}${player.reconnectTokenHash}`);
      }
      this.sortedSets.get("skyrush:{rooms}:disconnected")?.delete(JSON.stringify([previous.code, playerId]));
    }
    if (!next) return;
    for (const [playerId, player] of nextPlayers) {
      if (player.reconnectTokenHash) {
        this.strings.set(
          `${tokenPrefix}${player.reconnectTokenHash}`,
          JSON.stringify({ code: next.code, playerId }),
        );
      }
      if (player.disconnectedUntil != null && player.disconnectedUntil > now) {
        const key = "skyrush:{rooms}:disconnected";
        if (!this.sortedSets.has(key)) this.sortedSets.set(key, new Map());
        this.sortedSets.get(key).set(JSON.stringify([next.code, playerId]), player.disconnectedUntil);
      }
    }
  }
}

test("Redis-backed room managers share state and atomically enforce room capacity", async () => {
  const redis = new RedisCommandMock();
  const firstManager = new RoomManager({ store: new RedisRoomStore(redis) });
  const secondManager = new RoomManager({ store: new RedisRoomStore(redis) });
  const room = await firstManager.create("host", "Host");
  const joins = await Promise.allSettled(
    Array.from({ length: 10 }, (_, index) => (
      (index % 2 ? firstManager : secondManager).join(room.code, `guest-${index}`, `Guest ${index}`)
    )),
  );

  assert.equal(joins.filter((result) => result.status === "fulfilled").length, 7);
  assert.equal(joins.filter((result) => result.status === "rejected").length, 3);
  assert.equal((await secondManager.get(room.code)).players.size, 8);
});

test("Redis-backed reconnect indexes survive disconnect and rotate atomically on resume", async () => {
  const redis = new RedisCommandMock();
  const rooms = new RoomManager({ store: new RedisRoomStore(redis) });
  const room = await rooms.create("host-socket", "Host", "moderate", "old-hash");
  const now = Date.now();

  await rooms.markDisconnected("host-socket", room.code, now);
  assert.deepEqual(await redis.zrangebyscore("skyrush:{rooms}:disconnected", "-inf", now, "LIMIT", 0, 100), []);
  assert.equal((await rooms.store.findByReconnectTokenHash("old-hash")).playerId, "host-socket");
  const resumed = await rooms.resume("old-hash", "new-socket", "new-hash", now + 1);
  assert.equal(resumed.player.id, "new-socket");
  assert.equal(await rooms.store.findByReconnectTokenHash("old-hash"), null);
  assert.equal((await rooms.store.findByReconnectTokenHash("new-hash")).playerId, "new-socket");
  await rooms.markDisconnected("new-socket", room.code, now + 2);
  assert.equal((await rooms.expireDisconnected(now + 30_002)).length, 1);
  assert.equal(await rooms.store.findByReconnectTokenHash("new-hash"), null);
});

test("Redis-backed room state shares countdown deadlines and progress across managers", async () => {
  const redis = new RedisCommandMock();
  const firstManager = new RoomManager({ store: new RedisRoomStore(redis) });
  const recoveryManager = new RoomManager({ store: new RedisRoomStore(redis) });
  const game = new GameManager();
  const recoveryGame = new GameManager();
  const room = await firstManager.create("host-socket", "Host");

  await firstManager.mutate(room.code, (current) => {
    game.prepare(current, 1000);
    return { value: true };
  }, 1000);

  const persisted = await recoveryManager.get(room.code);
  assert.equal(persisted.countdownEndsAt, 4000);
  assert.equal(persisted.countdownValue, null);
  const resumed = await recoveryManager.mutate(room.code, (current) => {
    const step = recoveryGame.advanceCountdown(current, 2500);
    return step ? { value: step } : { changed: false };
  }, 2500);
  assert.deepEqual(resumed.value, { type: "tick", count: 2 });
  assert.equal((await firstManager.get(room.code)).countdownValue, 2);
});
