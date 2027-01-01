// The last screen: the visitor puts a detector on the Earth and sees how far it is from the first station and what it would receive.
import { fmt } from "./figure.js";
import { QUITO } from "./earth.js";
import { settle } from "./motion.js";

const el = (id) => document.getElementById(id), R = Math.PI / 180;
const PLACES = [["Mexico City", 19.4, -99.1], ["Madrid", 40.4, -3.7], ["Nairobi", -1.3, 36.8], ["Delhi", 28.6, 77.2], ["Tokyo", 35.7, 139.7], ["Sydney", -33.9, 151.2]];

/** Returns what to call when a place is touched. */
export function joinScreen(set, globe) {
  let grid = null, spot = { name: "Madrid", lat: 40.4, lon: -3.7 };
  /** The least rigidity a cosmic ray needs to arrive, between the values calculated every five degrees. */
  const rigidity = (lat, lon) => {
    const u = Math.max(0, Math.min(grid.rows.length - 1.001, (lat - grid.south) / grid.step)), v = ((((lon - grid.west) % 360) + 360) % 360) / grid.step, i = Math.floor(u), j = Math.floor(v), at = (r, c) => grid.rows[r][c % grid.rows[r].length], a = u - i, b = v - j;
    return (at(i, j) * (1 - b) + at(i, j + 1) * b) * (1 - a) + (at(i + 1, j) * (1 - b) + at(i + 1, j + 1) * b) * a;
  };
  function tell() {
    const far = 6371 * Math.acos(Math.min(1, Math.sin(spot.lat * R) * Math.sin(QUITO.lat * R) + Math.cos(spot.lat * R) * Math.cos(QUITO.lat * R) * Math.cos((spot.lon - QUITO.lon) * R)));
    set("j-name", spot.name ?? `${Math.abs(spot.lat).toFixed(1)}° ${spot.lat < 0 ? "S" : "N"}, ${Math.abs(spot.lon).toFixed(1)}° ${spot.lon < 0 ? "W" : "E"}`);
    set("j-far", fmt(Math.round(far / 10) * 10));
    if (grid) { const gap = rigidity(spot.lat, spot.lon) - grid.quito; set("j-say", far < 300 ? "Close enough for the two to check each other." : Math.abs(gap) < 1 ? "Almost the same cosmic rays arrive in both places, so each can check the other." : gap < 0 ? "The Earth’s magnetic field lets weaker cosmic rays in here. Few of them reach the first station." : "The Earth’s magnetic field lets only stronger cosmic rays in here than at the first station."); }
    document.querySelectorAll(".places button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === spot.name)));
  }
  const go = (lat, lon, name) => { spot = { lat, lon, name }; globe.show(lat, lon); tell(); settle(el("j-far").parentElement); };
  document.querySelector(".places").append(...PLACES.map(([name, lat, lon]) => { const b = document.createElement("button"); b.textContent = name; b.onclick = () => go(lat, lon, name); return b; }));
  fetch("../figure/data/cutoff.json").then((r) => r.json()).then((g) => { grid = g; tell(); });
  tell();
  return { go, open: () => globe.show(spot.lat, spot.lon) };
}
