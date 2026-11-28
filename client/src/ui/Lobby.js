const colors = (value) => `#${Number(value).toString(16).padStart(6, "0")}`;

export class Lobby {
  constructor() {
    this.code = document.querySelector("#lobby-code");
    this.players = document.querySelector("#lobby-players");
    this.notice = document.querySelector("#lobby-notice");
    this.startButton = document.querySelector("#start-race");
  }

  render(room, localId) {
    if (!room) return;
    this.code.textContent = room.code;
    document.querySelector("#lobby-difficulty").textContent = `${room.difficulty[0].toUpperCase()}${room.difficulty.slice(1)}`;
    this.players.replaceChildren();
    room.players.forEach((player) => {
      const row = document.createElement("div");
      row.className = "lobby-player";
      const swatch = document.createElement("span");
      swatch.className = "player-swatch";
      swatch.style.backgroundColor = colors(player.color);
      const name = document.createElement("strong");
      name.textContent = player.name;
      const status = document.createElement("small");
      status.textContent = !player.connected
        ? "Reconnecting"
        : player.id === room.hostId ? "Host" : "Ready";
      if (player.id === localId) status.textContent += " · You";
      row.append(swatch, name, status);
      this.players.append(row);
    });
    this.notice.textContent = `${room.players.length} of 8 players · ${room.hostId === localId ? "You are the host" : "Waiting for the host to start"}`;
    this.startButton.classList.toggle("hidden", room.hostId !== localId || room.status !== "lobby");
    this.startButton.innerHTML = room.status === "ended" ? "Race again <span>↗</span>" : "Start the race <span>↗</span>";
    this.startButton.disabled = room.players.length < 1;
  }
}
