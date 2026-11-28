import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { RoomManager } from "./rooms/RoomManager.js";
import { GameManager } from "./game/GameManager.js";

const app = express();
const httpServer = createServer(app);
const allowedOrigins = (process.env.CLIENT_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true }));
app.get("/health", (_request, response) => response.json({ status: "ok", game: "SkyRush 3D" }));

const io = new Server(httpServer, {
  cors: { origin: allowedOrigins.length ? allowedOrigins : true, methods: ["GET", "POST"] },
  maxHttpBufferSize: 16_000,
});
const rooms = new RoomManager();
const game = new GameManager();

function acknowledge(callback, response) {
  if (typeof callback === "function") callback(response);
}

function roomFor(socket) {
  return socket.data.roomCode ? rooms.get(socket.data.roomCode) : undefined;
}

function broadcastRoom(room) {
  io.to(room.code).emit("room:state", rooms.publicState(room));
}

function broadcastLeaderboard(room) {
  io.to(room.code).emit("game:leaderboard", game.leaderboard(room));
}

function removePlayer(socket, announce = true) {
  const removed = rooms.remove(socket.id);
  const code = socket.data.roomCode;
  socket.data.roomCode = null;
  if (!removed) return;
  socket.leave(removed.room.code);
  if (removed.state) {
    if (announce) io.to(removed.room.code).emit("room:notice", `${removed.player.name} left the room.`);
    io.to(removed.room.code).emit("room:state", removed.state);
    io.to(removed.room.code).emit("game:leaderboard", game.leaderboard(removed.room));
  }
  if (code && removed.room.players.size === 0) return;
}

io.on("connection", (socket) => {
  socket.on("room:create", (data, callback) => {
    if (roomFor(socket)) return acknowledge(callback, { ok: false, error: "Leave your current room before creating another." });
    const room = rooms.create(socket.id, data?.name, data?.difficulty);
    socket.data.roomCode = room.code;
    socket.join(room.code);
    broadcastRoom(room);
    acknowledge(callback, { ok: true, room: rooms.publicState(room), playerId: socket.id });
  });

  socket.on("room:join", (data, callback) => {
    if (roomFor(socket)) return acknowledge(callback, { ok: false, error: "Leave your current room before joining another." });
    try {
      const room = rooms.join(data?.code, socket.id, data?.name);
      socket.data.roomCode = room.code;
      socket.join(room.code);
      socket.to(room.code).emit("room:notice", `${room.players.get(socket.id).name} joined the room.`);
      broadcastRoom(room);
      acknowledge(callback, { ok: true, room: rooms.publicState(room), playerId: socket.id });
    } catch (error) {
      acknowledge(callback, { ok: false, error: error.message });
    }
  });

  socket.on("room:leave", (data, callback) => {
    if (typeof data === "function") callback = data;
    removePlayer(socket);
    acknowledge(callback, { ok: true });
  });

  socket.on("race:start", (data, callback) => {
    if (typeof data === "function") callback = data;
    const room = roomFor(socket);
    if (!room) return acknowledge(callback, { ok: false, error: "Join a room before starting a race." });
    if (room.hostId !== socket.id) return acknowledge(callback, { ok: false, error: "Only the host can start the race." });
    if (!["lobby", "ended"].includes(room.status)) return acknowledge(callback, { ok: false, error: "A race is already underway." });

    game.prepare(room);
    broadcastRoom(room);
    let count = 3;
    io.to(room.code).emit("race:countdown", count);
    const countdown = () => {
      count -= 1;
      if (count > 0) {
        io.to(room.code).emit("race:countdown", count);
        setTimeout(countdown, 1000);
        return;
      }
      const startedAt = Date.now();
      game.start(room, startedAt);
      io.to(room.code).emit("race:countdown", "go");
      io.to(room.code).emit("race:start", {
        startedAt,
        difficulty: room.difficulty,
        players: [...room.players.values()].map((player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          position: player.position,
        })),
      });
      broadcastLeaderboard(room);
      setTimeout(() => {
        if (room.status === "racing" && rooms.get(room.code) === room) broadcastRoom(room);
      }, 3200);
    };
    setTimeout(countdown, 1000);
    acknowledge(callback, { ok: true });
  });

  socket.on("game:position", (input) => {
    const room = roomFor(socket);
    const player = room?.players.get(socket.id);
    if (!room || !player) return;
    const result = game.acceptPosition(room, player, input);
    if (!result.accepted) return;

    socket.to(room.code).volatile.emit("game:state", {
      id: player.id,
      position: player.position,
      airborne: player.airborne,
      checkpoint: player.checkpoint,
      finished: player.finished,
    });

    if (result.checkpointReached !== null) {
      socket.emit("game:checkpoint", {
        index: result.checkpointReached,
        checkpoint: player.checkpoint,
      });
    }

    const now = Date.now();
    if (player.position.y < -12) {
      const spawn = game.respawn(room, player, now);
      if (spawn) {
        socket.emit("game:respawned", spawn);
        socket.to(room.code).emit("game:state", {
          id: player.id,
          position: spawn.position,
          airborne: false,
          checkpoint: player.checkpoint,
          finished: false,
        });
        broadcastLeaderboard(room);
        return;
      }
    }

    if (!room.lastLeaderboardAt || now - room.lastLeaderboardAt > 250 || result.finished || result.checkpointReached !== null) {
      room.lastLeaderboardAt = now;
      broadcastLeaderboard(room);
    }

    if (result.finished) {
      const board = game.leaderboard(room);
      io.to(room.code).emit("race:finish", {
        player: { id: player.id, name: player.name, finishTime: player.finishTime },
        leaderboard: board,
        allFinished: room.status === "ended",
      });
      io.to(room.code).emit("race:results", board);
      broadcastRoom(room);
    }
  });

  socket.on("game:requestRespawn", () => {
    const room = roomFor(socket);
    const player = room?.players.get(socket.id);
    if (!room || !player || player.position.y > -8) return;
    const spawn = game.respawn(room, player);
    if (!spawn) return;
    socket.emit("game:respawned", spawn);
    socket.to(room.code).emit("game:state", {
      id: player.id,
      position: spawn.position,
      airborne: false,
      checkpoint: player.checkpoint,
      finished: false,
    });
    broadcastLeaderboard(room);
  });

  socket.on("disconnect", () => removePlayer(socket));
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`SkyRush server listening on port ${port}`);
});
