import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";
import Redis from "ioredis";
import { createAdapter } from "@socket.io/redis-adapter";
import { RoomManager, RoomManagerError } from "./rooms/RoomManager.js";
import { RedisRoomStore } from "./rooms/RoomStore.js";
import { GameManager } from "./game/GameManager.js";

const allowedOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const redisUrl = process.env.REDIS_URL;

if (process.env.VERCEL && !redisUrl) {
  throw new Error("REDIS_URL must be configured for the Vercel deployment.");
}
if (process.env.VERCEL && allowedOrigins.length === 0) {
  throw new Error("CLIENT_ORIGIN must be configured for the Vercel deployment.");
}

const redis = redisUrl
  ? new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  })
  : null;
const redisPublisher = redis?.duplicate();
const redisSubscriber = redis?.duplicate();

if (redis) {
  await Promise.all([redis.ping(), redisPublisher.ping(), redisSubscriber.ping()]);
}

const app = express();
const httpServer = createServer(app);
const rooms = new RoomManager({
  ...(redis ? { store: new RedisRoomStore(redis) } : {}),
});
const game = new GameManager();

app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true }));
app.get(
  ["/health", "/api/socket-io/health"],
  (_request, response) => response.json({ status: "ok", game: "SkyRush 3D" }),
);

const io = new Server(httpServer, {
  path: "/api/socket-io/socket.io",
  cors: { origin: allowedOrigins.length ? allowedOrigins : true, methods: ["GET", "POST"] },
  allowRequest(request, callback) {
    const origin = request.headers.origin;
    const allowed = !origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin);
    callback(allowed ? null : "Origin not allowed", allowed);
  },
  maxHttpBufferSize: 16_000,
});

if (redisPublisher && redisSubscriber) {
  io.adapter(createAdapter(redisPublisher, redisSubscriber));
}

function acknowledge(callback, response) {
  if (typeof callback === "function") callback(response);
}

function reportSocketError(socket, error, callback) {
  console.error("Socket event failed:", error);
  const response = { ok: false, error: "The server could not complete that action." };
  acknowledge(callback, response);
  if (typeof callback !== "function" && socket.connected) {
    socket.emit("server:error", { message: response.error });
  }
}

function guard(socket, callback, action) {
  return Promise.resolve()
    .then(action)
    .catch((error) => reportSocketError(socket, error, callback));
}

function broadcastRoom(room) {
  if (room) io.to(room.code).emit("room:state", rooms.publicState(room));
}

function broadcastLeaderboard(room, now = Date.now()) {
  if (room) io.to(room.code).emit("game:leaderboard", game.leaderboard(room, now));
}

async function removePlayer(socket, announce = true) {
  const code = socket.data.roomCode;
  socket.data.roomCode = null;
  const removed = await rooms.remove(socket.id, code);
  if (!removed) return;
  await socket.leave(removed.room?.code ?? code);
  if (!removed.state || !removed.room) return;
  if (announce) io.to(removed.room.code).emit("room:notice", `${removed.player.name} left the room.`);
  broadcastRoom(removed.room);
  broadcastLeaderboard(removed.room);
}

async function startCountdown(code) {
  let count = 3;
  io.to(code).emit("race:countdown", count);

  const tick = async () => {
    count -= 1;
    if (count > 0) {
      io.to(code).emit("race:countdown", count);
      setTimeout(() => {
        void tick().catch((error) => console.error("Race countdown failed:", error));
      }, 1000);
      return;
    }

    const startedAt = Date.now();
    const updated = await rooms.mutate(code, (room) => {
      if (room.status !== "countdown") return { changed: false };
      game.start(room, startedAt);
      return { value: true };
    });
    if (!updated?.value) return;

    const room = updated.room;
    io.to(code).emit("race:countdown", "go");
    io.to(code).emit("race:start", {
      startedAt,
      difficulty: room.difficulty,
      players: [...room.players.values()].map(({ id, name, color, position }) => ({
        id,
        name,
        color,
        position,
      })),
    });
    broadcastLeaderboard(room, startedAt);
    setTimeout(() => {
      void rooms.get(code)
        .then((currentRoom) => {
          if (currentRoom?.status === "racing") broadcastRoom(currentRoom);
        })
        .catch((error) => console.error("Could not publish race state:", error));
    }, 3200);
  };

  setTimeout(() => {
    void tick().catch((error) => console.error("Race countdown failed:", error));
  }, 1000);
}

io.on("connection", (socket) => {
  socket.on("room:create", (data, callback) => {
    void guard(socket, callback, async () => {
      if (socket.data.roomCode) {
        acknowledge(callback, { ok: false, error: "Leave your current room before creating another." });
        return;
      }
      const room = await rooms.create(socket.id, data?.name, data?.difficulty);
      socket.data.roomCode = room.code;
      await socket.join(room.code);
      broadcastRoom(room);
      acknowledge(callback, { ok: true, room: rooms.publicState(room), playerId: socket.id });
    });
  });

  socket.on("room:join", (data, callback) => {
    void guard(socket, callback, async () => {
      if (socket.data.roomCode) {
        acknowledge(callback, { ok: false, error: "Leave your current room before joining another." });
        return;
      }
      let room;
      try {
        room = await rooms.join(data?.code, socket.id, data?.name);
      } catch (error) {
        if (error instanceof RoomManagerError) {
          acknowledge(callback, { ok: false, error: error.message });
          return;
        }
        throw error;
      }
      socket.data.roomCode = room.code;
      await socket.join(room.code);
      socket.to(room.code).emit("room:notice", `${room.players.get(socket.id).name} joined the room.`);
      broadcastRoom(room);
      acknowledge(callback, { ok: true, room: rooms.publicState(room), playerId: socket.id });
    });
  });

  socket.on("room:leave", (data, callback) => {
    if (typeof data === "function") callback = data;
    void guard(socket, callback, async () => {
      await removePlayer(socket);
      acknowledge(callback, { ok: true });
    });
  });

  socket.on("race:start", (data, callback) => {
    if (typeof data === "function") callback = data;
    void guard(socket, callback, async () => {
      const code = socket.data.roomCode;
      if (!code) {
        acknowledge(callback, { ok: false, error: "Join a room before starting a race." });
        return;
      }
      const updated = await rooms.mutate(code, (room) => {
        if (room.hostId !== socket.id) {
          return { changed: false, value: { ok: false, error: "Only the host can start the race." } };
        }
        if (!["lobby", "ended"].includes(room.status)) {
          return { changed: false, value: { ok: false, error: "A race is already underway." } };
        }
        game.prepare(room);
        return { value: { ok: true } };
      });
      if (!updated) {
        acknowledge(callback, { ok: false, error: "Join a room before starting a race." });
        return;
      }
      if (!updated.value?.ok) {
        acknowledge(callback, updated.value);
        return;
      }
      broadcastRoom(updated.room);
      void startCountdown(code).catch((error) => console.error("Could not start countdown:", error));
      acknowledge(callback, { ok: true });
    });
  });

  socket.on("game:position", (input) => {
    void guard(socket, undefined, async () => {
      const code = socket.data.roomCode;
      if (!code) return;
      const now = Date.now();
      const updated = await rooms.mutate(code, (room) => {
        const player = room.players.get(socket.id);
        if (!player) return { changed: false };
        const result = game.acceptPosition(room, player, input, now);
        if (!result.accepted) return { changed: false };

        const incomingState = {
          id: player.id,
          position: player.position,
          airborne: player.airborne,
          checkpoint: player.checkpoint,
          finished: player.finished,
        };
        let respawn = null;
        if (player.position.y < -12) respawn = game.respawn(room, player, now);

        let leaderboard = false;
        if (
          respawn
          || !room.lastLeaderboardAt
          || now - room.lastLeaderboardAt > 250
          || result.finished
          || result.checkpointReached !== null
        ) {
          room.lastLeaderboardAt = now;
          leaderboard = true;
        }
        return {
          value: {
            player,
            result,
            incomingState,
            respawn,
            leaderboard,
            finishBoard: result.finished ? game.leaderboard(room, now) : null,
          },
        };
      });
      const outcome = updated?.value;
      if (!outcome) return;

      socket.to(code).volatile.emit("game:state", outcome.incomingState);
      if (outcome.result.checkpointReached !== null) {
        socket.emit("game:checkpoint", {
          index: outcome.result.checkpointReached,
          checkpoint: outcome.player.checkpoint,
        });
      }
      if (outcome.respawn) {
        socket.emit("game:respawned", outcome.respawn);
        socket.to(code).emit("game:state", {
          id: outcome.player.id,
          position: outcome.respawn.position,
          airborne: false,
          checkpoint: outcome.player.checkpoint,
          finished: false,
        });
        broadcastLeaderboard(updated.room, now);
        return;
      }
      if (outcome.leaderboard) broadcastLeaderboard(updated.room, now);

      if (outcome.result.finished) {
        io.to(code).emit("race:finish", {
          player: {
            id: outcome.player.id,
            name: outcome.player.name,
            finishTime: outcome.player.finishTime,
          },
          leaderboard: outcome.finishBoard,
          allFinished: updated.room.status === "ended",
        });
        io.to(code).emit("race:results", outcome.finishBoard);
        broadcastRoom(updated.room);
      }
    });
  });

  socket.on("game:requestRespawn", () => {
    void guard(socket, undefined, async () => {
      const code = socket.data.roomCode;
      if (!code) return;
      const updated = await rooms.mutate(code, (room) => {
        const player = room.players.get(socket.id);
        if (!player || player.position.y > -8) return { changed: false };
        const spawn = game.respawn(room, player);
        if (!spawn) return { changed: false };
        return { value: { spawn, player } };
      });
      if (!updated?.value) return;
      const { spawn, player } = updated.value;
      socket.emit("game:respawned", spawn);
      socket.to(code).emit("game:state", {
        id: player.id,
        position: spawn.position,
        airborne: false,
        checkpoint: player.checkpoint,
        finished: false,
      });
      broadcastLeaderboard(updated.room);
    });
  });

  socket.on("disconnect", () => {
    void removePlayer(socket).catch((error) => console.error("Could not remove disconnected player:", error));
  });
});

export { app, httpServer, io, rooms, game, redis, redisPublisher, redisSubscriber };
