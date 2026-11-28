import { randomInt } from "node:crypto";
import { MemoryRoomStore } from "./RoomStore.js";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PLAYER_COLORS = [0xff7558, 0x4c9bd4, 0xb676d8, 0x49b99a, 0xe9aa46, 0x657ce0, 0xe16e9d, 0x78a94e];
const DIFFICULTIES = new Set(["easy", "moderate", "hard"]);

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

  async create(socketId, name, difficulty = "moderate") {
    let code = createCode();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const player = this.makePlayer(socketId, name, 0);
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

  async join(codeValue, socketId, name) {
    const code = typeof codeValue === "string" ? codeValue.trim().toUpperCase() : "";
    const updated = await this.mutate(code, (room) => {
      if (room.status !== "lobby") throw new RoomManagerError("This race has already started.");
      if (room.players.size >= 8) throw new RoomManagerError("This room is full. Ask the host for another room.");
      if (room.players.has(socketId)) throw new RoomManagerError("You are already in this room.");
      const usedColors = new Set([...room.players.values()].map((player) => player.color));
      const colorIndex = PLAYER_COLORS.findIndex((color) => !usedColors.has(color));
      const player = this.makePlayer(socketId, name, colorIndex);
      room.players.set(socketId, player);
      return { value: room };
    });
    if (!updated) throw new RoomManagerError("We couldn't find that room. Check the code and try again.");
    return updated.room;
  }

  makePlayer(id, name, colorIndex) {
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
    };
  }

  async get(code) {
    const entry = await this.store.get(code);
    return entry?.room ?? null;
  }

  async mutate(code, updateRoom) {
    for (let attempt = 0; attempt < this.maxRetries; attempt += 1) {
      const entry = await this.store.get(code);
      if (!entry) return null;
      const change = updateRoom(entry.room) ?? {};
      if (change.changed === false) return { room: entry.room, value: change.value };
      if (await this.store.compareAndSet(code, entry.version, change.deleteRoom ? null : entry.room)) {
        return { room: change.deleteRoom ? null : entry.room, value: change.value };
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(attempt + 1, 5)));
    }
    throw new Error("Room state changed too often. Please retry the action.");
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
    return { room: updated.room, ...updated.value };
  }

  publicState(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      difficulty: room.difficulty,
      status: room.status,
      players: [...room.players.values()].map(({ id, name, color, checkpoint, progress, finished, finishTime }) => ({
        id,
        name,
        color,
        checkpoint,
        progress,
        finished,
        finishTime,
      })),
    };
  }
}
