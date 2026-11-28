import { normalizeDifficulty } from "../game/difficulty.js";

export class Menu {
  constructor() {
    this.main = document.querySelector("#main-menu");
    this.joinPanel = document.querySelector("#join-panel");
    this.lobby = document.querySelector("#lobby-screen");
    this.nameInput = document.querySelector("#player-name");
    this.nameInput.value = localStorage.getItem("skyrush-player-name") || this.nameInput.value;
    this.nameInput.addEventListener("change", () => localStorage.setItem("skyrush-player-name", this.playerName));
    this.settings = {
      difficulty: normalizeDifficulty(localStorage.getItem("skyrush-difficulty")),
      sensitivity: this.readNumber("skyrush-sensitivity", 1, 0.5, 2),
      fieldOfView: this.readNumber("skyrush-fov", 54, 48, 72),
      invertLook: localStorage.getItem("skyrush-invert-look") === "true",
      cameraShake: localStorage.getItem("skyrush-camera-shake") !== "false",
    };
    document.querySelector("#difficulty-mode").value = this.settings.difficulty;
    document.querySelector("#sensitivity").value = String(this.settings.sensitivity);
    document.querySelector("#field-of-view").value = String(this.settings.fieldOfView);
    document.querySelector("#invert-look").checked = this.settings.invertLook;
    document.querySelector("#camera-shake").checked = this.settings.cameraShake;
    ["#difficulty-mode", "#sensitivity", "#field-of-view", "#invert-look", "#camera-shake"].forEach((selector) => {
      document.querySelector(selector).addEventListener("input", () => this.updateSettings());
      document.querySelector(selector).addEventListener("change", () => this.updateSettings());
    });
    document.querySelectorAll("[data-open]").forEach((button) => {
      button.addEventListener("click", () => this.open(button.dataset.open));
    });
    document.querySelectorAll("[data-close]").forEach((button) => {
      button.addEventListener("click", () => button.closest(".dialog-screen").classList.add("hidden"));
    });
    document.querySelectorAll(".dialog-screen").forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.classList.add("hidden");
      });
    });
    document.querySelector("#room-code").addEventListener("input", (event) => {
      event.target.value = event.target.value.replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase();
    });
  }

  get playerName() {
    const value = this.nameInput.value.trim().replace(/\s+/g, " ").slice(0, 18);
    return value || "Sky Runner";
  }

  get difficulty() {
    return this.settings.difficulty;
  }

  readNumber(key, fallback, min, max) {
    const stored = Number(localStorage.getItem(key));
    return Number.isFinite(stored) && stored >= min && stored <= max ? stored : fallback;
  }

  updateSettings() {
    this.settings = {
      difficulty: normalizeDifficulty(document.querySelector("#difficulty-mode").value),
      sensitivity: Number(document.querySelector("#sensitivity").value),
      fieldOfView: Number(document.querySelector("#field-of-view").value),
      invertLook: document.querySelector("#invert-look").checked,
      cameraShake: document.querySelector("#camera-shake").checked,
    };
    localStorage.setItem("skyrush-difficulty", this.settings.difficulty);
    localStorage.setItem("skyrush-sensitivity", String(this.settings.sensitivity));
    localStorage.setItem("skyrush-fov", String(this.settings.fieldOfView));
    localStorage.setItem("skyrush-invert-look", String(this.settings.invertLook));
    localStorage.setItem("skyrush-camera-shake", String(this.settings.cameraShake));
    window.dispatchEvent(new CustomEvent("skyrush:settings", { detail: this.settings }));
  }

  open(id) {
    document.querySelector(`#${id}`)?.classList.remove("hidden");
  }

  closeAllDialogs() {
    document.querySelectorAll(".dialog-screen").forEach((panel) => panel.classList.add("hidden"));
  }

  showLobby() {
    this.closeAllDialogs();
    document.body.classList.remove("is-playing");
    document.body.classList.add("is-lobby");
    this.main.classList.add("hidden");
    this.lobby.classList.remove("hidden");
  }

  showMain() {
    this.closeAllDialogs();
    document.body.classList.remove("is-playing", "is-lobby");
    this.lobby.classList.add("hidden");
    this.main.classList.remove("hidden");
  }

  showGame() {
    this.closeAllDialogs();
    document.body.classList.remove("is-lobby");
    document.body.classList.add("is-playing");
    this.main.classList.add("hidden");
    this.lobby.classList.add("hidden");
  }
}
