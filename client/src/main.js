import "./style.css";
import { Game } from "./game/Game.js";
import { Network } from "./multiplayer/Network.js";
import { Menu } from "./ui/Menu.js";
import { Lobby } from "./ui/Lobby.js";

const menu = new Menu();
const lobby = new Lobby();
const game = new Game();
let network;
let currentRoom = null;

function showNotice(message) {
  const toast = document.querySelector("#connection-toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(showNotice.timer);
  showNotice.timer = setTimeout(() => toast.classList.add("hidden"), 3600);
}

function handleError(error) {
  showNotice(error.message || String(error));
}

network = new Network({
  onError: (message) => showNotice(message),
  onDisconnect: (reason) => {
    if (currentRoom && reason !== "io client disconnect") {
      showNotice("Connection lost. Trying to restore your room...");
    }
  },
  onRoomState: (room) => {
    currentRoom = room;
    game.setDifficulty(room.difficulty);
    game.syncRoomPlayers(room);
    lobby.render(room, network.socket.id);
  },
  onPlayerResumed: (data) => game.onPlayerResumed(data),
  onSessionResumed: (response) => {
    void game.ready.then(() => {
      currentRoom = response.room;
      game.setDifficulty(response.room.difficulty);
      lobby.render(response.room, response.playerId);
      if (response.race) {
        game.beginRace(response.race);
        menu.showGame();
      } else {
        const player = response.room.players.find((entry) => entry.id === response.playerId);
        game.enterLobby(player);
        menu.showLobby();
        if (response.countdown) game.showCountdown(response.countdown);
      }
      showNotice("Your room and race progress have been restored.");
    }).catch((error) => handleError(error));
  },
  onResumeExpired: (message) => {
    currentRoom = null;
    game.returnToLobby();
    menu.showMain();
    showNotice(message ?? "Your reconnect window expired. Join a room to play again.");
  },
  onNotice: (message) => {
    document.querySelector("#lobby-notice").textContent = message;
  },
  onPlayerState: (state) => game.applyRemoteState(state),
  onLeaderboard: (board) => game.updateLeaderboard(board),
  onCheckpoint: (data) => game.onCheckpoint(data),
  onRespawn: (data) => game.onRespawn(data),
  onCountdown: (count) => game.showCountdown(count),
  onRaceStart: (data) => {
    game.beginRace(data);
    menu.showGame();
  },
  onRaceFinish: (data) => game.onFinish(data),
  onRaceResults: (board) => game.updateLeaderboard(board),
  onRestart: () => {
    document.querySelector("#result-panel").classList.add("hidden");
    game.returnToLobby();
    menu.showLobby();
  },
});
game.setNetwork(network);

async function createRoom() {
  try {
    const response = await network.createRoom(menu.playerName, menu.difficulty);
    currentRoom = response.room;
    game.setDifficulty(response.room.difficulty);
    const player = response.room.players.find((entry) => entry.id === response.playerId);
    game.enterLobby(player);
    lobby.render(response.room, response.playerId);
    menu.showLobby();
  } catch (error) {
    handleError(error);
  }
}

async function joinRoom() {
  const code = document.querySelector("#room-code").value;
  try {
    const response = await network.joinRoom(code, menu.playerName);
    currentRoom = response.room;
    game.setDifficulty(response.room.difficulty);
    const player = response.room.players.find((entry) => entry.id === response.playerId);
    game.enterLobby(player);
    lobby.render(response.room, response.playerId);
    menu.showLobby();
  } catch (error) {
    handleError(error);
  }
}

document.querySelector("#create-room").addEventListener("click", createRoom);
document.querySelector("#open-join").addEventListener("click", () => menu.open("join-panel"));
document.querySelector("#join-room").addEventListener("click", joinRoom);
document.querySelector("#room-code").addEventListener("keydown", (event) => {
  if (event.key === "Enter") joinRoom();
});
document.querySelector("#start-race").addEventListener("click", async () => {
  try {
    await network.startRace();
  } catch (error) {
    handleError(error);
  }
});
document.querySelector("#leave-lobby").addEventListener("click", async () => {
  try {
    await network.leaveRoom();
    currentRoom = null;
    game.returnToLobby();
    menu.showMain();
  } catch (error) {
    handleError(error);
  }
});
document.querySelector("#pause-button").addEventListener("click", () => game.pause());
document.querySelector("#resume-game").addEventListener("click", () => game.resume());
document.querySelector("#return-lobby").addEventListener("click", () => {
  game.returnToLobby();
  menu.showLobby();
});
document.querySelector("#result-lobby").addEventListener("click", () => {
  game.returnToLobby();
  menu.showLobby();
});

await game.ready;
