import { randomInt } from "node:crypto";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PLAYER_COLORS = [0xff7558, 0x4c9bd4, 0xb676d8, 0x49b99a, 0xe9aa46, 0x657ce0, 0xe16e9d, 0x78a94e];
const DIFFICULTIES = new Set(["easy", "moderate", "hard"]);

export function sanitizeName(value) {
  if (typeof value !== "string") return "Sky Runner";
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 18);
  return cleaned || "Sky Runner";
}

function createCode() {
  return Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  create(socketId, name, difficulty = "moderate") {
    let code = createCode();
    while (this.rooms.has(code)) code = createCode();
    const player = this.makePlayer(socketId, name, 0);
    const room = {
      code,
      hostId: socketId,
      difficulty: DIFFICULTIES.has(difficulty) ? difficulty : "moderate",
      players: new Map([[socketId, player]]),
      status: "lobby",
      createdAt: Date.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  join(codeValue, socketId, name) {
    const code = typeof codeValue === "string" ? codeValue.trim().toUpperCase() : "";
    const room = this.rooms.get(code);
    if (!room) throw new Error("We couldn't find that room. Check the code and try again.");
    if (room.status !== "lobby") throw new Error("This race has already started.");
    if (room.players.size >= 8) throw new Error("This room is full. Ask the host for another room.");
    if (room.players.has(socketId)) throw new Error("You are already in this room.");
    const usedColors = new Set([...room.players.values()].map((player) => player.color));
    const colorIndex = PLAYER_COLORS.findIndex((color) => !usedColors.has(color));
    const player = this.makePlayer(socketId, name, colorIndex);
    room.players.set(socketId, player);
    return room;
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

  get(code) {
    return this.rooms.get(code);
  }

  remove(socketId) {
    for (const room of this.rooms.values()) {
      const player = room.players.get(socketId);
      if (!player) continue;
      room.players.delete(socketId);
      if (room.players.size === 0) {
        this.rooms.delete(room.code);
        return { room, player, state: null };
      }
      if (room.hostId === socketId) room.hostId = room.players.keys().next().value;
      return { room, player, state: this.publicState(room) };
    }
    return null;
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
