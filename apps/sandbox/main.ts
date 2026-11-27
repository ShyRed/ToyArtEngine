/**
 * Sandbox entry point: the app used to develop and try the engine.
 * For now it creates a stub game and shows an HTML/CSS overlay.
 *
 * @module
 */
import { createGame } from "@toyart/engine";

const container = document.getElementById("game");
if (!container) {
  throw new Error('Sandbox: missing <div id="game"> in index.html.');
}

const game = createGame({ container, style: "diorama" });
await game.start();

const overlay = document.createElement("div");
overlay.className = "sandbox-overlay";

const card = document.createElement("div");
card.className = "sandbox-card";
card.textContent = "ToyArtEngine sandbox — engine features arrive in M01";

overlay.append(card);
container.append(overlay);
