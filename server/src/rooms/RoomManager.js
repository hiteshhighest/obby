import { randomInt } from "node:crypto";
import { MemoryRoomStore } from "./RoomStore.js";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PLAYER_COLORS = [0xff7558, 0x4c9bd4, 0xb676d8, 0x49b99a, 0xe9aa46, 0x657ce0, 0xe16e9d, 0x78a94e];
const DIFFICULTIES = new Set(["easy", "moderate", "hard"]);
export const RECONNECT_GRACE_MS = 30_000;

export class RoomManagerError extends Error {}

export function sanitizeName(value) {
  if (typeof value !== "string") return "Sky Runner";
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 18);
  return cleaned || "Sky Runner";
}

function createCode() {
  return Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
}

export class RoomManager {
  constructor({ store = new MemoryRoomStore(), maxRetries = 12 } = {}) {
    this.store = store;
    this.maxRetries = maxRetries;
  }

  async create(socketId, name, difficulty = "moderate", reconnectTokenHash = null) {
    let code = createCode();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const player = this.makePlayer(socketId, name, 0, reconnectTokenHash);
      const room = {
        code,
        hostId: socketId,
        difficulty: DIFFICULTIES.has(difficulty) ? difficulty : "moderate",
        players: new Map([[socketId, player]]),
        status: "lobby",
        createdAt: Date.now(),
      };
      if (await this.store.create(code, room)) return room;
      code = createCode();
    }
    throw new Error("Could not allocate a room code. Please try again.");
  }

  async join(codeValue, socketId, name, reconnectTokenHash = null) {
    const code = typeof codeValue === "string" ? codeValue.trim().toUpperCase() : "";
    const updated = await this.mutate(code, (room) => {
      if (room.status !== "lobby") throw new RoomManagerError("This race has already started.");
      if (room.players.size >= 8) throw new RoomManagerError("This room is full. Ask the host for another room.");
      if (room.players.has(socketId)) throw new RoomManagerError("You are already in this room.");
      const usedColors = new Set([...room.players.values()].map((player) => player.color));
      const colorIndex = PLAYER_COLORS.findIndex((color) => !usedColors.has(color));
      const player = this.makePlayer(socketId, name, colorIndex, reconnectTokenHash);
      room.players.set(socketId, player);
      return { value: room };
    });
    if (!updated) throw new RoomManagerError("We couldn't find that room. Check the code and try again.");
    return updated.room;
  }

  makePlayer(id, name, colorIndex, reconnectTokenHash = null) {
    return {
      id,
      name: sanitizeName(name),
      color: PLAYER_COLORS[colorIndex % PLAYER_COLORS.length],
      position: { x: 0, y: 0.86, z: 0 },
      checkpoint: 0,
      progress: 0,
      finished: false,
      finishTime: null,
      airborne: false,
      connected: true,
      disconnectedUntil: null,
      reconnectTokenHash,
      lastSeenAt: Date.now(),
    };
  }

  async get(code) {
    const updated = await this.mutate(code, () => ({ changed: false }));
    return updated?.room ?? null;
  }

  async mutate(code, updateRoom, now = Date.now()) {
    for (let attempt = 0; attempt < this.maxRetries; attempt += 1) {
      const entry = await this.store.get(code);
      if (!entry) return null;
      const expired = this.pruneExpired(entry.room, now);
      const change = updateRoom(entry.room, now) ?? {};
      if (change.changed === false && expired.length === 0) {
        return { room: entry.room, value: change.value, expired };
      }

      const deleteRoom = change.deleteRoom || entry.room.players.size === 0;
      const nextRoom = deleteRoom ? null : entry.room;
      if (await this.store.compareAndSet(code, entry.version, nextRoom, now)) {
        return { room: nextRoom, value: change.value, expired };
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(attempt + 1, 5)));
    }
    throw new Error("Room state changed too often. Please retry the action.");
  }

  pruneExpired(room, now) {
    const expired = [];
    for (const [id, player] of room.players) {
      if (player.disconnectedUntil !== null && player.disconnectedUntil <= now) {
        room.players.delete(id);
        expired.push(player);
      }
    }
    if (expired.some((player) => player.id === room.hostId)) {
      room.hostId = room.players.keys().next().value ?? null;
    }
    return expired;
  }

  async markDisconnected(socketId, code, now = Date.now()) {
    if (!code) return null;
    const updated = await this.mutate(code, (room) => {
      const player = room.players.get(socketId);
      if (!player || !player.connected) return { changed: false };
      player.connected = false;
      player.disconnectedUntil = now + RECONNECT_GRACE_MS;
      return { value: { player, state: this.publicState(room) } };
    }, now);
    if (!updated?.value) return null;
    return { room: updated.room, ...updated.value, expired: updated.expired };
  }

  async heartbeat(socketId, code, now = Date.now()) {
    if (!code) return null;
    return this.mutate(code, (room) => {
      const player = room.players.get(socketId);
      if (!player?.connected || now - player.lastSeenAt < 4000) return { changed: false };
      player.lastSeenAt = now;
      return { value: true };
    }, now);
  }

  async resume(tokenHash, newSocketId, newTokenHash, now = Date.now()) {
    const mapping = await this.store.findByReconnectTokenHash(tokenHash);
    if (!mapping) throw new RoomManagerError("This reconnect link is no longer valid. Rejoin the room.");

    const updated = await this.mutate(mapping.code, (room) => {
      const player = room.players.get(mapping.playerId);
      if (!player) return { value: { expired: true } };
      if (player.reconnectTokenHash !== tokenHash) {
        throw new RoomManagerError("Your reconnect window has expired. Rejoin the room.");
      }
      if (
        player.connected
        && player.disconnectedUntil === null
        && now - player.lastSeenAt > RECONNECT_GRACE_MS
      ) {
        room.players.delete(mapping.playerId);
        if (room.hostId === mapping.playerId) room.hostId = room.players.keys().next().value ?? null;
        return { value: { expired: true } };
      }
      if (!player.connected && (player.disconnectedUntil === null || player.disconnectedUntil <= now)) {
        return { value: { expired: true } };
      }
      if (player.connected && player.disconnectedUntil !== null) {
        throw new RoomManagerError("Your reconnect window has expired. Rejoin the room.");
      }

      room.players.delete(mapping.playerId);
      player.id = newSocketId;
      player.connected = true;
      player.disconnectedUntil = null;
      player.reconnectTokenHash = newTokenHash;
      room.players.set(newSocketId, player);
      if (room.hostId === mapping.playerId) room.hostId = newSocketId;
      return { value: { player, previousId: mapping.playerId } };
    }, now);

    if (!updated?.value) {
      throw new RoomManagerError("Your reconnect window has expired. Rejoin the room.");
    }
    if (updated.value.expired) {
      return { room: updated.room, expired: true };
    }
    return { room: updated.room, ...updated.value, expired: false };
  }

  async expireDisconnected(now = Date.now()) {
    const refs = await this.store.listExpiredDisconnected(now);
    const byCode = new Map();
    for (const { code, playerId } of refs) {
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code).push(playerId);
    }

    const expiredRooms = [];
    for (const [code, playerIds] of byCode) {
      const updated = await this.mutate(code, () => ({ changed: false }), now);
      if (updated?.expired.length) {
        expiredRooms.push({ room: updated.room, players: updated.expired });
      } else if (!updated) {
        await Promise.all(playerIds.map((playerId) => this.store.removeDisconnectedRef(code, playerId)));
      }
    }
    return expiredRooms;
  }

  async remove(socketId, code) {
    if (!code) return null;
    const updated = await this.mutate(code, (room) => {
      const player = room.players.get(socketId);
      if (!player) return { changed: false };
      room.players.delete(socketId);
      if (room.players.size === 0) {
        return { value: { player, state: null }, deleteRoom: true };
      }
      if (room.hostId === socketId) room.hostId = room.players.keys().next().value;
      return { value: { player, state: this.publicState(room) } };
    });
    if (!updated?.value) return null;
    return { room: updated.room, ...updated.value, expired: updated.expired };
  }

  publicState(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      difficulty: room.difficulty,
      status: room.status,
      players: [...room.players.values()].map(({
        id,
        name,
        color,
        position,
        checkpoint,
        progress,
        finished,
        finishTime,
        airborne,
        connected,
      }) => ({
        id,
        name,
        color,
        position,
        checkpoint,
        progress,
        finished,
        finishTime,
        airborne,
        connected,
      })),
    };
  }
}
