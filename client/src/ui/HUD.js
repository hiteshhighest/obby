import { renderLeaderboard, renderResults } from "./Leaderboard.js";

export class HUD {
  constructor() {
    this.root = document.querySelector("#game-hud");
    this.name = document.querySelector("#hud-name");
    this.checkpoint = document.querySelector("#hud-checkpoint");
    this.raceLabel = document.querySelector("#race-label");
    this.raceTime = document.querySelector("#race-time");
    this.playerCount = document.querySelector("#player-count");
    this.leaderboard = document.querySelector("#leaderboard");
    this.toast = document.querySelector("#hud-toast");
    this.toastTimer = null;
    this.localId = null;
    this.players = [];
  }

  show(name, id) {
    this.name.textContent = name;
    this.localId = id;
    this.root.classList.remove("hidden");
  }

  hide() {
    this.root.classList.add("hidden");
  }

  setCheckpoint(label) {
    this.checkpoint.textContent = label;
    this.toastMessage(`${label} reached`);
  }

  setCountdown(count) {
    this.raceLabel.textContent = count === "go" ? "RUN!" : "GET READY";
    this.raceTime.textContent = count === "go" ? "GO" : String(count);
  }

  setTime(seconds) {
    this.raceLabel.textContent = "RACE TIME";
    this.raceTime.textContent = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  }

  updateLeaderboard(players) {
    this.players = players;
    this.playerCount.textContent = String(players.length);
    renderLeaderboard(this.leaderboard, players, this.localId);
  }

  toastMessage(message) {
    this.toast.textContent = message;
    this.toast.classList.remove("hidden");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.add("hidden"), 2100);
  }

  showResults(players) {
    renderResults(document.querySelector("#result-standings"), players);
    const local = players.find((player) => player.id === this.localId);
    const winner = players[0];
    document.querySelector("#result-title").textContent = local?.finished && winner?.id === this.localId ? "You flew it!" : "What a run.";
    document.querySelector("#result-kicker").textContent = winner ? `${winner.name} reached the flag first` : "Race complete";
    document.querySelector("#result-copy").textContent = local?.finished
      ? `Your finish time: ${Math.floor(local.finishTime / 60)}:${(local.finishTime % 60).toFixed(1).padStart(4, "0")}`
      : "Your crew is still flying. The board updates as everyone finishes.";
    document.querySelector("#result-panel").classList.remove("hidden");
  }
}
