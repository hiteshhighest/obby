import { io } from "socket.io-client";

const serverUrl = import.meta.env.VITE_SERVER_URL || window.location.origin;

export class Network {
  constructor(handlers) {
    this.handlers = handlers;
    this.socket = io(serverUrl, {
      autoConnect: false,
      path: "/api/socket-io/socket.io",
      transports: ["websocket"],
      timeout: 8000,
    });
    this.socket.on("connect_error", (error) => handlers.onError?.(`Could not connect to the race server: ${error.message}`));
    this.socket.on("disconnect", (reason) => handlers.onDisconnect?.(reason));
    this.socket.on("server:error", (error) => handlers.onError?.(error.message ?? "The race server reported an error."));
    this.socket.on("room:state", (room) => handlers.onRoomState?.(room));
    this.socket.on("room:notice", (notice) => handlers.onNotice?.(notice));
    this.socket.on("game:state", (state) => handlers.onPlayerState?.(state));
    this.socket.on("game:leaderboard", (board) => handlers.onLeaderboard?.(board));
    this.socket.on("game:checkpoint", (data) => handlers.onCheckpoint?.(data));
    this.socket.on("game:respawned", (data) => handlers.onRespawn?.(data));
    this.socket.on("race:countdown", (count) => handlers.onCountdown?.(count));
    this.socket.on("race:start", (data) => handlers.onRaceStart?.(data));
    this.socket.on("race:finish", (data) => handlers.onRaceFinish?.(data));
    this.socket.on("race:results", (board) => handlers.onRaceResults?.(board));
    this.socket.on("race:restart", (data) => handlers.onRestart?.(data));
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

  createRoom(name, difficulty) {
    return this.request("room:create", { name, difficulty });
  }

  joinRoom(code, name) {
    return this.request("room:join", { code, name });
  }

  startRace() {
    return this.request("race:start");
  }

  leaveRoom() {
    return this.request("room:leave");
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
