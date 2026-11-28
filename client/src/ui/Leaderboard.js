function formatTime(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

export function renderLeaderboard(element, players, localId) {
  element.replaceChildren();
  players.slice(0, 8).forEach((player, index) => {
    const row = document.createElement("div");
    row.className = `leader-row${player.id === localId ? " is-self" : ""}`;
    const dot = document.createElement("span");
    dot.className = "leader-dot";
    dot.style.backgroundColor = `#${Number(player.color).toString(16).padStart(6, "0")}`;
    const name = document.createElement("span");
    name.className = "leader-name";
    name.textContent = `${index + 1}. ${player.name}`;
    const time = document.createElement("span");
    time.className = "leader-time";
    time.textContent = player.finished ? formatTime(player.finishTime) : `${Math.round((player.progress ?? 0) * 100)}%`;
    row.append(dot, name, time);
    element.append(row);
  });
}

export function renderResults(element, players) {
  element.replaceChildren();
  players.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "result-row";
    const name = document.createElement("span");
    name.textContent = `${index + 1}. ${player.name}${player.finished ? "" : " · still flying"}`;
    const time = document.createElement("strong");
    time.textContent = player.finished ? formatTime(player.finishTime) : "—";
    row.append(name, time);
    element.append(row);
  });
}
