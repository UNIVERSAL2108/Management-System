
import { db } from "./firebase.js";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const container = document.getElementById("fixtureContainer");
const category = new URLSearchParams(location.search).get("category") || "";

const fixtureId = `kata_${category}`
  .replaceAll("|", "_")
  .replaceAll(" ", "");

const fixtureRef = doc(db, "kataFixtures", fixtureId);

let players = [];
let bouts = [];
let isLocked = false;

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function smartPair(list) {
  const remaining = [...list];
  const result = [];

  while (remaining.length) {
    const aka = remaining.shift();

    if (!remaining.length) {
      result.push({ aka, ao: null });
      break;
    }

    let index = remaining.findIndex(
      p => p.coach !== aka.coach && p.academy !== aka.academy
    );

    if (index === -1) index = 0;

    result.push({
      aka,
      ao: remaining.splice(index, 1)[0]
    });
  }

  return result;
}

function render() {
  let html = `
    <div class="stat-card">
      <h2>${esc(category)}</h2>

      <p>Eligible checked-in players: ${players.length}</p>

      <p>Status: ${isLocked ? "🔒 Locked" : "🔓 Unlocked"}</p>
  `;

  bouts.forEach((bout, index) => {
    html += `
      <div class="fixture-card"
        style="background:#111827;padding:15px;border-radius:14px;
        margin-bottom:15px;border:1px solid #374151">

        <h3>Match ${index + 1}</h3>

        <label>🔴 AKA</label>

        <select id="aka-${index}" ${isLocked ? "disabled" : ""}>
          <option value="">Select Player</option>

          ${players.map(p => `
            <option value="${esc(p.id)}"
              ${p.id === bout.aka?.id ? "selected" : ""}>
              ${esc(p.name)} — ${esc(p.academy || "No academy")}
            </option>
          `).join("")}
        </select>

        <br><br>

        <label>🔵 AO</label>

        <select id="ao-${index}" ${isLocked ? "disabled" : ""}>
          <option value="BYE" ${!bout.ao ? "selected" : ""}>
            BYE
          </option>

          ${players.map(p => `
            <option value="${esc(p.id)}"
              ${p.id === bout.ao?.id ? "selected" : ""}>
              ${esc(p.name)} — ${esc(p.academy || "No academy")}
            </option>
          `).join("")}
        </select>
      </div>
    `;
  });

  html += `
    </div>

    <button id="saveBtn" ${isLocked ? "disabled" : ""}>
      💾 Save Pairings
    </button>

    <br><br>

    <button id="lockBtn">
      ${isLocked ? "🔓 Unlock Fixture" : "🔒 Lock Fixture"}
    </button>

    <br><br>

    <button id="rebuildBtn" ${isLocked ? "disabled" : ""}>
      🔄 Rebuild Fixture
    </button>
  `;

  container.innerHTML = html;

  document.getElementById("saveBtn")
    .addEventListener("click", savePairings);

  document.getElementById("lockBtn")
    .addEventListener("click", toggleLock);

  document.getElementById("rebuildBtn")
    .addEventListener("click", rebuild);
}

async function savePairings() {
  try {
    const used = new Set();

    const updated = bouts.map((bout, index) => {
      const akaId = document.getElementById(`aka-${index}`).value;
      const aoId = document.getElementById(`ao-${index}`).value;

      const aka = players.find(p => p.id === akaId) || null;

      const ao = aoId === "BYE"
        ? null
        : players.find(p => p.id === aoId) || null;

      if (!aka) {
        throw new Error(`Select AKA for Match ${index + 1}.`);
      }

      for (const player of [aka, ao].filter(Boolean)) {
        if (used.has(player.id)) {
          throw new Error(`${player.name} is assigned more than once.`);
        }

        used.add(player.id);
      }

      return { aka, ao };
    });

    bouts = updated;

    await updateDoc(fixtureRef, {
      bouts,
      updatedAt: new Date().toISOString()
    });

    render();
    alert("Kata pairings saved successfully.");

  } catch (error) {
    alert(error.message);
  }
}

async function toggleLock() {
  try {
    const newState = !isLocked;

    await updateDoc(fixtureRef, {
      isLocked: newState
    });

    isLocked = newState;
    render();

  } catch (error) {
    alert(error.message);
  }
}

async function rebuild() {
  const confirmed = confirm(
    "Rebuild Kata fixture? Existing pairings will be replaced."
  );

  if (!confirmed) return;

  try {
    bouts = smartPair(players);
    isLocked = false;

    await updateDoc(fixtureRef, {
      bouts,
      isLocked: false,
      updatedAt: new Date().toISOString()
    });

    render();
    alert("Kata fixture rebuilt successfully.");

  } catch (error) {
    alert(`Rebuild failed: ${error.message}`);
  }
}

async function init() {
  if (!category) {
    container.textContent = "Category missing.";
    return;
  }

  try {
    const snapshot = await getDocs(collection(db, "participants"));

    players = snapshot.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(player =>
        player.checkedIn === true &&
        (player.eventType === "Kata" || player.eventType === "Both") &&
        `${player.division} | ${player.gender} | Kata` === category
      );

    if (!players.length) {
      container.innerHTML = `
        <h2>No checked-in Kata players found.</h2>
        <p>Mark attendance before generating the fixture.</p>
      `;
      return;
    }

    const existing = await getDoc(fixtureRef);

    if (existing.exists()) {
      const data = existing.data();

      bouts = data.bouts || [];
      isLocked = !!data.isLocked;

      if (!bouts.length) {
        bouts = smartPair(players);

        await updateDoc(fixtureRef, {
          bouts,
          updatedAt: new Date().toISOString()
        });
      }

    } else {
      bouts = smartPair(players);

      await setDoc(fixtureRef, {
        category,
        bouts,
        isLocked: false,
        createdAt: new Date().toISOString()
      });
    }

    render();

  } catch (error) {
    console.error(error);
    container.textContent = `Error loading Kata admin: ${error.message}`;
  }
}

init();
