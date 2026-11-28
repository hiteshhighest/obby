import { io } from "socket.io-client";

const serverUrl = import.meta.env.VITE_SERVER_URL || window.location.origin;
const SESSION_KEY = "skyrush.reconnect";

function readSession() {
  const saved = sessionStorage.getItem(SESSION_KEY);
  if (!saved) return null;
  try {
    const session = JSON.parse(saved);
    if (typeof session.token === "string" && typeof session.roomCode === "string") return session;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
  }
  return null;
}

export class Network {
  constructor(handlers) {
    this.handlers = handlers;
    this.session = readSession();
    this.resuming = false;
    this.resumeAttempt = null;
    this.socket = io(serverUrl, {
      autoConnect: false,
      path: "/api/socket-io/socket.io",
      transports: ["websocket"],
      timeout: 8000,
    });
    this.socket.on("connect", () => {
      this.socket.emit("room:heartbeat");
      if (this.session) {
        this.resumeAttempt = this.resumeSession().finally(() => {
          this.resumeAttempt = null;
        });
      }
    });
    setInterval(() => {
      if (this.socket.connected) this.socket.emit("room:heartbeat");
    }, 5000);
    this.socket.on("connect_error", (error) => handlers.onError?.(`Could not connect to the race server: ${error.message}`));
    this.socket.on("disconnect", (reason) => handlers.onDisconnect?.(reason));
    this.socket.on("server:error", (error) => handlers.onError?.(error.message ?? "The race server reported an error."));
    this.socket.on("room:state", (room) => handlers.onRoomState?.(room));
    this.socket.on("room:notice", (notice) => handlers.onNotice?.(notice));
    this.socket.on("game:state", (state) => handlers.onPlayerState?.(state));
    this.socket.on("game:player-resumed", (data) => handlers.onPlayerResumed?.(data));
    this.socket.on("game:leaderboard", (board) => handlers.onLeaderboard?.(board));
    this.socket.on("game:checkpoint", (data) => handlers.onCheckpoint?.(data));
    this.socket.on("game:respawned", (data) => handlers.onRespawn?.(data));
    this.socket.on("race:countdown", (count) => handlers.onCountdown?.(count));
    this.socket.on("race:start", (data) => handlers.onRaceStart?.(data));
    this.socket.on("race:finish", (data) => handlers.onRaceFinish?.(data));
    this.socket.on("race:results", (board) => handlers.onRaceResults?.(board));
    this.socket.on("race:restart", (data) => handlers.onRestart?.(data));
    if (this.session) {
      void this.connect().catch((error) => handlers.onError?.(`Could not restore your room: ${error.message}`));
    }
  }

  connect() {
    if (this.socket.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onConnect = () => {
        cleanup();
        resolve();
      };
      const onError = (error) => {
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        this.socket.off("connect", onConnect);
        this.socket.off("connect_error", onError);
      };
      this.socket.once("connect", onConnect);
      this.socket.once("connect_error", onError);
      this.socket.connect();
    });
  }

  async request(event, data = {}) {
    await this.connect();
    if (this.resumeAttempt) await this.resumeAttempt;
    return new Promise((resolve, reject) => {
      this.socket.timeout(7000).emit(event, data, (error, response) => {
        if (error) {
          reject(new Error("The server did not respond. Please try again."));
          return;
        }
        if (!response?.ok) {
          reject(new Error(response?.error ?? "That action could not be completed."));
          return;
        }
        resolve(response);
      });
    });
  }

  async createRoom(name, difficulty) {
    const response = await this.request("room:create", { name, difficulty });
    this.saveSession(response.reconnectToken, response.room.code);
    return response;
  }

  async joinRoom(code, name) {
    const response = await this.request("room:join", { code, name });
    this.saveSession(response.reconnectToken, response.room.code);
    return response;
  }

  async resumeSession() {
    if (!this.session || this.resuming || !this.socket.connected) return;
    this.resuming = true;
    try {
      const response = await new Promise((resolve, reject) => {
        this.socket.timeout(7000).emit("session:resume", { token: this.session.token }, (error, result) => {
          if (error) reject(new Error("The server did not respond while restoring your room."));
          else resolve(result);
        });
      });
      if (!response?.ok) {
        if (response?.expired) {
          this.clearSession();
          this.handlers.onResumeExpired?.(response.error);
        } else {
          this.handlers.onError?.(response?.error ?? "Your room could not be restored.");
        }
        return;
      }
      this.saveSession(response.reconnectToken, response.room.code);
      this.handlers.onSessionResumed?.(response);
    } catch (error) {
      this.handlers.onError?.(error.message);
    } finally {
      this.resuming = false;
    }
  }

  saveSession(token, roomCode) {
    if (typeof token !== "string" || !roomCode) {
      throw new Error("The server did not provide reconnect credentials.");
    }
    this.session = { token, roomCode };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
  }

  clearSession() {
    this.session = null;
    sessionStorage.removeItem(SESSION_KEY);
  }

  startRace() {
    return this.request("race:start");
  }

  async leaveRoom() {
    const response = await this.request("room:leave");
    this.clearSession();
    return response;
  }

  sendPosition(position) {
    if (this.socket.connected) this.socket.volatile.emit("game:position", position);
  }

  requestRespawn() {
    if (this.socket.connected) this.socket.emit("game:requestRespawn");
  }

  disconnect() {
    this.socket.disconnect();
  }
}
