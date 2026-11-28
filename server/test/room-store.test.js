import test from "node:test";
import assert from "node:assert/strict";
import { RoomManager } from "../src/rooms/RoomManager.js";
import { RedisRoomStore } from "../src/rooms/RoomStore.js";

class RedisCommandMock {
  constructor() {
    this.hashes = new Map();
  }

  async eval(script, _keyCount, key, ...args) {
    const hash = this.hashes.get(key);
    if (script.startsWith("-- CREATE_ROOM")) {
      if (hash) return 0;
      this.hashes.set(key, { state: args[0], version: "0" });
      return 1;
    }

    if (script.startsWith("-- COMPARE_AND_SET_ROOM")) {
      if (!hash || Number(hash.version) !== Number(args[0])) return 0;
      if (args[1] === "delete") {
        this.hashes.delete(key);
        return 1;
      }
      hash.state = args[2];
      hash.version = String(Number(args[0]) + 1);
      return 1;
    }

    throw new Error("Unexpected Redis script.");
  }

  async hmget(key, ...fields) {
    const hash = this.hashes.get(key);
    return fields.map((field) => hash?.[field] ?? null);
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
