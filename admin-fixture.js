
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

const fixtureId = category.replaceAll("|", "_").replaceAll(" ", "");
const fixtureRef = doc(db, "fixtures", fixtureId);

let players = [];
let rounds = [];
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
  const pairs = [];

  while (remaining.length) {
    const aka = remaining.shift();

    if (!remaining.length) {
      pairs.push([aka, null]);
      break;
    }

    let index = remaining.findIndex(
      p => p.academy !== aka.academy && p.coach !== aka.coach
    );

    if (index === -1) index = 0;

    pairs.push([aka, remaining.splice(index, 1)[0]]);
  }

  return pairs;
}

function buildRounds(list) {
  const first = smartPair(list).map(([aka, ao], i) => ({
    boutNo: i + 1,
    aka,
    ao,
    winner: ao ? null : aka,
    winnerSide: ao ? null : "AKA"
  }));

  const result = [
    { roundName: "Round 1", bouts: first }
  ];

  let count = first.length;
  let roundNo = 2;

  while (count > 1) {
    const nextCount = Math.ceil(count / 2);

    result.push({
      roundName: nextCount === 1 ? "Final" : `Round ${roundNo}`,
      bouts: Array.from({ length: nextCount }, (_, i) => ({
        boutNo: i + 1,
        aka: null,
        ao: null,
        winner: null,
        winnerSide: null
      }))
    });

    count = nextCount;
    roundNo++;
  }

  for (let r = 0; r < result.length - 1; r++) {
    result[r].bouts.forEach((bout, i) => {
      if (bout.winner) {
        const next = result[r + 1].bouts[Math.floor(i / 2)];

        if (next) {
          next[i % 2 === 0 ? "aka" : "ao"] = bout.winner;
        }
      }
    });
  }

  return result;
}

function playerOptions(selected) {
  return `
    <option value="">Select Player</option>
    ${players.map(p => `
      <option value="${esc(p.id)}"
        ${p.id === selected?.id ? "selected" : ""}>
        ${esc(p.name)} — ${esc(p.academy || "No academy")}
      </option>
    `).join("")}
  `;
}

function render() {
  let html = `
    <div class="stat-card">
      <h2>${esc(category)}</h2>
      <p>Eligible checked-in players: ${players.length}</p>
      <p>Status: ${isLocked ? "🔒 Locked" : "🔓 Unlocked"}</p>
  `;

  rounds.forEach((round, ri) => {
    html += `
      <h2 style="margin-top:25px;color:#facc15">
        ${esc(round.roundName)}
      </h2>
    `;

    round.bouts.forEach((bout, bi) => {
      html += `
        <div class="fixture-card"
          style="background:#111827;padding:15px;border-radius:12px;
          margin-bottom:15px;border:1px solid #374151">

          <h3>Bout ${bi + 1}</h3>
      `;

      if (ri === 0) {
        html += `
          <label>🔴 AKA</label>
          <select id="aka-${bi}" ${isLocked ? "disabled" : ""}>
            ${playerOptions(bout.aka)}
          </select>

          <br><br>

          <label>🔵 AO</label>
          <select id="ao-${bi}" ${isLocked ? "disabled" : ""}>
            <option value="BYE" ${!bout.ao ? "selected" : ""}>BYE</option>

            ${players.map(p => `
              <option value="${esc(p.id)}"
                ${p.id === bout.ao?.id ? "selected" : ""}>
                ${esc(p.name)} — ${esc(p.academy || "No academy")}
              </option>
            `).join("")}
          </select>
        `;
      } else {
        html += `
          <p>🔴 AKA: ${esc(bout.aka?.name || "Waiting for previous winner")}</p>
          <p>🔵 AO: ${esc(bout.ao?.name || "Waiting for previous winner")}</p>
        `;
      }

      if (bout.winner) {
        html += `
          <p style="color:#22c55e">
            ✅ Winner: ${esc(bout.winner.name)} (${esc(bout.winnerSide)})
          </p>
        `;
      } else if (bout.aka || bout.ao) {
        html += `
          <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
            <button data-winner="${ri}:${bi}:AKA"
              ${isLocked || !bout.aka || !bout.ao ? "disabled" : ""}>
              🔴 AKA Wins
            </button>

            <button data-winner="${ri}:${bi}:AO"
              ${isLocked || !bout.ao ? "disabled" : ""}>
              🔵 AO Wins
            </button>
          </div>
        `;
      }

      html += "</div>";
    });
  });

  html += `
    </div>

    <button id="saveBtn" ${isLocked ? "disabled" : ""}>
      💾 Save First Round Pairings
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

  document.getElementById("saveBtn").addEventListener("click", savePairings);
  document.getElementById("lockBtn").addEventListener("click", toggleLock);
  document.getElementById("rebuildBtn").addEventListener("click", rebuild);

  container.querySelectorAll("[data-winner]").forEach(button => {
    button.addEventListener("click", () => {
      const [r, b, side] = button.dataset.winner.split(":");
      selectWinner(Number(r), Number(b), side);
    });
  });
}

async function savePairings() {
  try {
    const used = new Set();

    const updated = rounds[0].bouts.map((bout, i) => {
      const akaId = document.getElementById(`aka-${i}`).value;
      const aoId = document.getElementById(`ao-${i}`).value;

      const aka = players.find(p => p.id === akaId) || null;
      const ao = aoId === "BYE"
        ? null
        : players.find(p => p.id === aoId) || null;

      if (!aka) throw new Error(`Select AKA for Bout ${i + 1}.`);

      for (const p of [aka, ao].filter(Boolean)) {
        if (used.has(p.id)) {
          throw new Error(`${p.name} is assigned more than once.`);
        }
        used.add(p.id);
      }

      return {
        boutNo: i + 1,
        aka,
        ao,
        winner: ao ? null : aka,
        winnerSide: ao ? null : "AKA"
      };
    });

    const updatedRounds = rounds.map(round => ({
      ...round,
      bouts: round.bouts.map(b => ({ ...b }))
    }));

    updatedRounds[0].bouts = updated;

    // Clear old results and refill automatic BYE winners.
    for (let r = 1; r < updatedRounds.length; r++) {
      updatedRounds[r].bouts.forEach(b => {
        b.aka = null;
        b.ao = null;
        b.winner = null;
        b.winnerSide = null;
      });
    }

    for (let i = 0; i < updated.length; i++) {
      if (updated[i].winner && updatedRounds[1]) {
        const next = updatedRounds[1].bouts[Math.floor(i / 2)];
        if (next) {
          next[i % 2 === 0 ? "aka" : "ao"] = updated[i].winner;
        }
      }
    }

    await updateDoc(fixtureRef, { rounds: updatedRounds });

    rounds = updatedRounds;
    render();
    alert("Pairings saved successfully.");

  } catch (error) {
    alert(error.message);
  }
}

async function toggleLock() {
  try {
    const newState = !isLocked;

    await updateDoc(fixtureRef, { isLocked: newState });

    isLocked = newState;
    render();

  } catch (error) {
    alert(error.message);
  }
}

async function rebuild() {
  if (!confirm("Rebuild fixture? Existing pairings and winner results will be replaced.")) {
    return;
  }

  try {
    rounds = buildRounds(players);
    isLocked = false;

    await updateDoc(fixtureRef, {
      rounds,
      isLocked: false,
      updatedAt: new Date().toISOString()
    });

    render();
    alert("Fixture rebuilt successfully.");

  } catch (error) {
    alert(`Rebuild failed: ${error.message}`);
  }
}

async function selectWinner(roundIndex, boutIndex, side) {
  if (isLocked) return;

  try {
    const snap = await getDoc(fixtureRef);

    if (!snap.exists()) throw new Error("Fixture not found.");

    const updatedRounds = snap.data().rounds || [];
    const bout = updatedRounds[roundIndex]?.bouts?.[boutIndex];

    if (!bout) throw new Error("Bout not found.");

    const winner = side === "AKA" ? bout.aka : bout.ao;

    if (!winner) throw new Error("No player on that side.");

    if (!bout.ao) throw new Error("This is a BYE. The player advances automatically.");

    bout.winner = winner;
    bout.winnerSide = side;

    const next = updatedRounds[roundIndex + 1]?.bouts?.[Math.floor(boutIndex / 2)];

    if (next) {
      const slot = boutIndex % 2 === 0 ? "aka" : "ao";

      next[slot] = winner;
      next.winner = null;
      next.winnerSide = null;

      // Clear later rounds because this result has changed.
      for (let r = roundIndex + 2; r < updatedRounds.length; r++) {
        updatedRounds[r].bouts.forEach(b => {
          b.aka = null;
          b.ao = null;
          b.winner = null;
          b.winnerSide = null;
        });
      }
    }

    await updateDoc(fixtureRef, { rounds: updatedRounds });

    rounds = updatedRounds;
    render();

  } catch (error) {
    alert(error.message);
  }
}

async function init() {
  if (!category) {
    container.textContent = "Category missing.";
    return;
  }

  try {
    const snap = await getDocs(collection(db, "participants"));

    players = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(p =>
        p.checkedIn === true &&
        (p.eventType === "Kumite" || p.eventType === "Both") &&
        `${p.division} | ${p.gender} | ${p.kumiteCategory}` === category
      );

    if (!players.length) {
      container.innerHTML = "<h2>No checked-in Kumite players found. Mark attendance first.</h2>";
      return;
    }

    const fixtureSnap = await getDoc(fixtureRef);

    if (fixtureSnap.exists()) {
      const data = fixtureSnap.data();
      rounds = data.rounds || [];
      isLocked = !!data.isLocked;
    } else {
      rounds = buildRounds(players);

      await setDoc(fixtureRef, {
        category,
        rounds,
        isLocked: false,
        createdAt: new Date().toISOString()
      });
    }

    if (!rounds.length) {
      rounds = buildRounds(players);
      await updateDoc(fixtureRef, { rounds });
    }

    render();

  } catch (error) {
    console.error(error);
    container.textContent = `Error loading admin fixture: ${error.message}`;
  }
}

init();
