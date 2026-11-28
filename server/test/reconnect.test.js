import test from "node:test";
import assert from "node:assert/strict";
import { RoomManager, RECONNECT_GRACE_MS } from "../src/rooms/RoomManager.js";
import { MemoryRoomStore } from "../src/rooms/RoomStore.js";
import { hashReconnectCredential, issueReconnectCredential } from "../src/rooms/reconnectCredentials.js";

test("reconnect credentials are random bearer secrets and only hashes are indexed", async () => {
  const first = issueReconnectCredential();
  const second = issueReconnectCredential();
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashReconnectCredential(first.token));
  assert.equal(hashReconnectCredential("not-a-token"), null);

  const store = new MemoryRoomStore();
  const rooms = new RoomManager({ store });
  const room = await rooms.create("host-socket", "Host", "moderate", first.tokenHash);
  const persisted = await store.get(room.code);
  assert.equal(persisted.room.players.get("host-socket").reconnectTokenHash, first.tokenHash);
  assert.equal(JSON.stringify([...persisted.room.players.values()]).includes(first.token), false);
  assert.equal((await store.findByReconnectTokenHash(first.tokenHash)).playerId, "host-socket");
});

test("resume rotates credentials and restores race position and checkpoint during grace", async () => {
  const store = new MemoryRoomStore();
  const rooms = new RoomManager({ store });
  const originalHash = "original-secret-hash";
  const rotatedHash = "rotated-secret-hash";
  const room = await rooms.create("host-socket", "Host", "hard", originalHash);
  await rooms.join(room.code, "guest-socket", "Guest", "guest-secret-hash");
  const now = Date.now();

  await rooms.mutate(room.code, (current) => {
    current.status = "racing";
    current.startedAt = now - 12_000;
    const player = current.players.get("host-socket");
    player.position = { x: 2, y: 4.06, z: 112 };
    player.checkpoint = 4;
    player.progress = 0.4;
    player.airborne = true;
    return { value: true };
  }, now);

  const disconnected = await rooms.markDisconnected("host-socket", room.code, now);
  assert.equal(disconnected.player.disconnectedUntil, now + RECONNECT_GRACE_MS);
  assert.equal(disconnected.room.hostId, "host-socket");
  assert.equal(disconnected.room.players.get("host-socket").connected, false);

  const resumed = await rooms.resume(originalHash, "new-host-socket", rotatedHash, now + RECONNECT_GRACE_MS - 1);
  assert.equal(resumed.expired, false);
  const restored = resumed.room.players.get("new-host-socket");
  assert.equal(resumed.room.hostId, "new-host-socket");
  assert.equal(resumed.room.status, "racing");
  assert.deepEqual(restored.position, { x: 2, y: 4.06, z: 112 });
  assert.equal(restored.checkpoint, 4);
  assert.equal(restored.progress, 0.4);
  assert.equal(restored.airborne, true);
  assert.equal(restored.connected, true);
  assert.equal(restored.disconnectedUntil, null);
  assert.equal(await store.findByReconnectTokenHash(originalHash), null);
  assert.equal((await store.findByReconnectTokenHash(rotatedHash)).playerId, "new-host-socket");
  await assert.rejects(
    () => rooms.resume(originalHash, "replay-socket", "another-hash", now + RECONNECT_GRACE_MS - 1),
    /no longer valid/,
  );
});

test("a valid credential replaces a socket whose disconnect was not observed yet", async () => {
  const store = new MemoryRoomStore();
  const rooms = new RoomManager({ store });
  const room = await rooms.create("old-socket", "Runner", "moderate", "active-token-hash");

  const resumed = await rooms.resume("active-token-hash", "new-socket", "rotated-token-hash");
  assert.equal(resumed.expired, false);
  assert.equal(resumed.previousId, "old-socket");
  assert.equal(resumed.room.players.has("old-socket"), false);
  assert.equal(resumed.room.players.get("new-socket").connected, true);
  assert.equal((await store.findByReconnectTokenHash("rotated-token-hash")).playerId, "new-socket");
  assert.equal(await store.findByReconnectTokenHash("active-token-hash"), null);
});

test("persisted heartbeat deadlines prevent stale connected records from blocking reconnect", async () => {
  const store = new MemoryRoomStore();
  const rooms = new RoomManager({ store });
  const room = await rooms.create("stale-socket", "Runner", "moderate", "stale-token-hash");
  const now = Date.now();
  await rooms.mutate(room.code, (current) => {
    current.players.get("stale-socket").lastSeenAt = now - RECONNECT_GRACE_MS - 1;
    return { value: true };
  }, now);

  const expired = await rooms.resume("stale-token-hash", "new-socket", "new-token-hash", now);
  assert.equal(expired.expired, true);
  assert.equal(expired.room, null);
  assert.equal(await rooms.get(room.code), null);
  assert.equal(await store.findByReconnectTokenHash("stale-token-hash"), null);
});

test("expired disconnected players are removed and their host role transfers after the grace period", async () => {
  const store = new MemoryRoomStore();
  const rooms = new RoomManager({ store });
  const room = await rooms.create("host-socket", "Host", "moderate", "host-token-hash");
  await rooms.join(room.code, "guest-socket", "Guest", "guest-token-hash");
  const now = Date.now();

  await rooms.markDisconnected("host-socket", room.code, now);
  assert.deepEqual(await rooms.expireDisconnected(now + RECONNECT_GRACE_MS - 1), []);

  const expiredRooms = await rooms.expireDisconnected(now + RECONNECT_GRACE_MS);
  assert.equal(expiredRooms.length, 1);
  assert.equal(expiredRooms[0].players[0].name, "Host");
  assert.equal(expiredRooms[0].room.hostId, "guest-socket");
  assert.equal(expiredRooms[0].room.players.has("host-socket"), false);
  assert.equal(await store.findByReconnectTokenHash("host-token-hash"), null);
  await assert.rejects(
    () => rooms.resume("host-token-hash", "late-socket", "late-token", now + RECONNECT_GRACE_MS),
    /no longer valid/,
  );
});
