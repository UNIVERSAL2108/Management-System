
import { db } from "./firebase.js";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const container = document.getElementById("fixtureContainer");
const category = new URLSearchParams(location.search).get("category") || "";

const fixtureId = category.replaceAll("|", "_").replaceAll(" ", "");

function smartPair(players) {
  const remaining = [...players];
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

function buildRounds(players) {
  const firstRound = smartPair(players).map(([aka, ao], i) => ({
    boutNo: i + 1,
    aka,
    ao,
    winner: ao ? null : aka,
    winnerSide: ao ? null : "AKA"
  }));

  const rounds = [
    { roundName: "Round 1", bouts: firstRound }
  ];

  let count = firstRound.length;
  let roundNo = 2;

  while (count > 1) {
    const nextCount = Math.ceil(count / 2);

    rounds.push({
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

  // Advance BYE winners automatically.
  for (let r = 0; r < rounds.length - 1; r++) {
    rounds[r].bouts.forEach((bout, i) => {
      if (bout.winner) {
        const nextBout = rounds[r + 1].bouts[Math.floor(i / 2)];

        if (nextBout) {
          nextBout[i % 2 === 0 ? "aka" : "ao"] = bout.winner;
        }
      }
    });
  }

  return rounds;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

async function loadFixture() {
  if (!category) {
    container.textContent = "Category missing.";
    return;
  }

  try {
    const participantSnap = await getDocs(collection(db, "participants"));

    const players = participantSnap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(p =>
        p.checkedIn === true &&
        (p.eventType === "Kumite" || p.eventType === "Both") &&
        `${p.division} | ${p.gender} | ${p.kumiteCategory}` === category
      );

    if (!players.length) {
      container.innerHTML = "<h2>No checked-in Kumite players found.</h2>";
      return;
    }

    const fixtureRef = doc(db, "fixtures", fixtureId);
    const fixtureSnap = await getDoc(fixtureRef);

    let rounds;

    if (fixtureSnap.exists()) {
      rounds = fixtureSnap.data().rounds || [];

      if (!rounds.length) {
        rounds = buildRounds(players);

        await setDoc(fixtureRef, {
          category,
          rounds,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
    } else {
      rounds = buildRounds(players);

      await setDoc(fixtureRef, {
        category,
        rounds,
        isLocked: false,
        createdAt: new Date().toISOString()
      });
    }

    let html = `
      <div class="stat-card">
        <h2>${escapeHtml(category)}</h2>
        <p>Total checked-in players: ${players.length}</p>
    `;

    rounds.forEach((round, roundIndex) => {
      html += `
        <h2 style="margin-top:30px;color:#facc15">
          ${escapeHtml(round.roundName)}
        </h2>
      `;

      round.bouts.forEach((bout, index) => {
        html += `
          <div class="fixture-card"
            style="background:#111827;padding:15px;border-radius:14px;
            margin-bottom:15px;border:1px solid #374151">

            <h3>Bout ${index + 1}</h3>

            <p>🔴 AKA: ${escapeHtml(bout.aka?.name || "Waiting...")}</p>
            <p>🔵 AO: ${escapeHtml(bout.ao?.name || (bout.aka ? "BYE" : "Waiting..."))}</p>

            ${
              bout.winner
                ? `<p style="color:#22c55e">✅ Winner: ${escapeHtml(bout.winner.name)}</p>`
                : ""
            }
          </div>
        `;
      });
    });

    html += "</div>";
    container.innerHTML = html;

  } catch (error) {
    console.error(error);
    container.textContent = `Error loading fixture: ${error.message}`;
  }
}

loadFixture();
