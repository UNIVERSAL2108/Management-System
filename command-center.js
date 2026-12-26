
// command-center.js

import { db } from "./firebase.js";

import {
  collection,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  getFixtureStatus
} from "./tournament-utils.js";


// ==================================================
// DOM HELPERS
// ==================================================

const $ = id => document.getElementById(id);

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function getRounds(data) {
  if (Array.isArray(data?.rounds)) {
    return data.rounds;
  }

  // Compatibility with older Kata fixtures.
  if (Array.isArray(data?.bouts) && data.bouts.length) {
    return [{
      roundName: "Matches",
      bouts: data.bouts
    }];
  }

  return [];
}

function getStatus(data) {
  const rounds = getRounds(data);
  const calculated = getFixtureStatus(rounds);

  if (data?.status === "Done" || data?.isDone === true) {
    return "Done";
  }

  if (calculated.isDone) {
    return "Done";
  }

  if (data?.status === "In Progress" || calculated.status === "In Progress") {
    return "In Progress";
  }

  return "Not Started";
}

function getChampion(data) {
  if (data?.finalWinner?.name) {
    return data.finalWinner.name;
  }

  const rounds = getRounds(data);
  const calculated = getFixtureStatus(rounds);

  return calculated.finalWinner?.name || "";
}

function countCompletedBouts(data) {
  const rounds = getRounds(data);

  return rounds.reduce((total, round) => {
    return total + (round.bouts || []).filter(bout => !!bout.winner).length;
  }, 0);
}

function countTotalBouts(data) {
  const rounds = getRounds(data);

  return rounds.reduce((total, round) => {
    return total + (round.bouts || []).length;
  }, 0);
}

function getUpdatedTime(data) {
  const value = data?.updatedAt;

  if (!value) return 0;

  if (typeof value.toMillis === "function") {
    return value.toMillis();
  }

  if (value instanceof Date) {
    return value.getTime();
  }

  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  return 0;
}


// ==================================================
// LIVE DATA STATE
// ==================================================

let participants = [];
let kataFixtures = [];
let kumiteFixtures = [];

let dataReady = {
  participants: false,
  kata: false,
  kumite: false
};

let unsubscribers = [];


// ==================================================
// PARTICIPANT CATEGORY HELPERS
// ==================================================

function getKataCategory(player) {
  return `${player.division} | ${player.gender} | Kata`;
}

function getKumiteCategory(player) {
  return `${player.division} | ${player.gender} | ${player.kumiteCategory}`;
}

function getParticipantCategories(eventKey) {
  const categoryMap = new Map();

  participants
    .filter(player => player.checkedIn === true)
    .filter(player => {
      return eventKey === "kata"
        ? player.eventType === "Kata" || player.eventType === "Both"
        : player.eventType === "Kumite" || player.eventType === "Both";
    })
    .forEach(player => {
      const category = eventKey === "kata"
        ? getKataCategory(player)
        : getKumiteCategory(player);

      if (
        !category ||
        category.includes("undefined") ||
        category.includes("null")
      ) {
        return;
      }

      if (!categoryMap.has(category)) {
        categoryMap.set(category, []);
      }

      categoryMap.get(category).push(player);
    });

  return categoryMap;
}


// ==================================================
// COMBINE CATEGORY AND FIXTURE DATA
// ==================================================

function buildCategoryRows(eventKey, fixtureDocuments) {
  const participantGroups = getParticipantCategories(eventKey);
  const fixtureMap = new Map();

  fixtureDocuments.forEach(document => {
    if (document.category) {
      fixtureMap.set(document.category, document);
    }
  });

  const allCategories = new Set([
    ...participantGroups.keys(),
    ...fixtureMap.keys()
  ]);

  return [...allCategories]
    .map(category => {
      const fixture = fixtureMap.get(category) || null;
      const group = participantGroups.get(category) || [];

      const status = fixture
        ? getStatus(fixture)
        : "Not Started";

      return {
        event: eventKey === "kata" ? "Kata" : "Kumite",
        category,
        participantCount: group.length,
        status,
        champion: fixture ? getChampion(fixture) : "",
        fixture,
        updatedAt: getUpdatedTime(fixture)
      };
    })
    .sort((a, b) => a.category.localeCompare(b.category));
}


// ==================================================
// STATUS HTML
// ==================================================

function statusHTML(status) {
  if (status === "Done") {
    return `<span class="cc-status cc-done">DONE</span>`;
  }

  if (status === "In Progress") {
    return `<span class="cc-status cc-progress-status">IN PROGRESS</span>`;
  }

  return `<span class="cc-status cc-pending">NOT STARTED</span>`;
}


// ==================================================
// RENDER PARTICIPANT STATISTICS
// ==================================================

function renderParticipantStats() {
  const total = participants.length;

  const present = participants.filter(
    player => player.checkedIn === true
  ).length;

  const pending = total - present;

  const attendance = total
    ? Math.round((present / total) * 100)
    : 0;

  setText("totalParticipants", total);
  setText("presentParticipants", present);
  setText("pendingParticipants", pending);
  setText("attendancePercent", `${attendance}%`);
}


// ==================================================
// RENDER TOURNAMENT STATISTICS
// ==================================================

function renderTournamentStats(rows) {
  const kataRows = rows.filter(row => row.event === "Kata");
  const kumiteRows = rows.filter(row => row.event === "Kumite");

  const allRows = [...kataRows, ...kumiteRows];

  const completed = allRows.filter(
    row => row.status === "Done"
  ).length;

  const completedBoutCount = [...kataFixtures, ...kumiteFixtures]
    .reduce((total, fixture) => {
      return total + countCompletedBouts(fixture);
    }, 0);

  setText("kataCategories", kataRows.length);
  setText("kumiteCategories", kumiteRows.length);
  setText("completedCategories", completed);
  setText("completedBouts", completedBoutCount);

  const kataCompleted = kataRows.filter(
    row => row.status === "Done"
  ).length;

  const kumiteCompleted = kumiteRows.filter(
    row => row.status === "Done"
  ).length;

  setText("kataCompleted", kataCompleted);
  setText(
    "kataStatusNote",
    `${kataRows.length - kataCompleted} remaining of ${kataRows.length}`
  );

  setText("kumiteCompleted", kumiteCompleted);
  setText(
    "kumiteStatusNote",
    `${kumiteRows.length - kumiteCompleted} remaining of ${kumiteRows.length}`
  );


  const totalCategories = allRows.length;

  const percentage = totalCategories
    ? Math.round((completed / totalCategories) * 100)
    : 0;

  setText("completionText", `${percentage}%`);
  setText(
    "completionSummary",
    `${completed} of ${totalCategories} categories completed.`
  );

  const bar = $("completionBar");

  if (bar) {
    bar.style.width = `${percentage}%`;
  }
}


// ==================================================
// RENDER CATEGORY TABLE
// ==================================================

function renderCategoryTable(rows) {
  const body = $("categoryStatusBody");

  if (!body) return;

  if (!rows.length) {
    body.innerHTML = `
      <tr>
        <td colspan="5" class="cc-empty">
          No tournament categories found.
        </td>
      </tr>
    `;

    return;
  }

  body.innerHTML = rows.map(row => `
    <tr>
      <td>${escapeHTML(row.event)}</td>
      <td>${escapeHTML(row.category)}</td>
      <td>${row.participantCount}</td>
      <td>${statusHTML(row.status)}</td>
      <td>${escapeHTML(row.champion || "—")}</td>
    </tr>
  `).join("");
}


// ==================================================
// RENDER RECENT RESULTS
// ==================================================

function renderRecentResults(rows) {
  const container = $("recentResults");

  if (!container) return;

  const completed = rows
    .filter(row => row.status === "Done")
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 8);

  if (!completed.length) {
    container.innerHTML = `
      <p class="cc-empty">
        No completed categories yet.
      </p>
    `;

    return;
  }

  container.innerHTML = completed.map(row => `
    <div class="cc-event-card">
      <div>
        <h3>
          🏆 ${escapeHTML(row.champion || "Champion recorded")}
        </h3>

        <p>
          ${escapeHTML(row.event)} · ${escapeHTML(row.category)}
        </p>
      </div>

      <strong style="color:#22c55e">
        COMPLETED
      </strong>
    </div>
  `).join("");
}


// ==================================================
// MAIN RENDER
// ==================================================

function renderDashboard() {
  if (
    !dataReady.participants ||
    !dataReady.kata ||
    !dataReady.kumite
  ) {
    setText("lastUpdated", "Connecting to championship database...");
    return;
  }

  renderParticipantStats();

  const kataRows = buildCategoryRows("kata", kataFixtures);
  const kumiteRows = buildCategoryRows("kumite", kumiteFixtures);

  const allRows = [...kataRows, ...kumiteRows];

  renderTournamentStats(allRows);
  renderCategoryTable(allRows);
  renderRecentResults(allRows);

  const now = new Date();

  setText(
    "lastUpdated",
    `Last synchronized: ${now.toLocaleTimeString()}`
  );
}


// ==================================================
// FIRESTORE LIVE LISTENERS
// ==================================================

function showConnectionError(error) {
  console.error("Command Center Firestore error:", error);

  setText(
    "lastUpdated",
    `Database error: ${error.message}`
  );
}

function startLiveListeners() {

  const participantsUnsubscribe = onSnapshot(
    collection(db, "participants"),

    snapshot => {
      participants = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
      }));

      dataReady.participants = true;

      renderDashboard();
    },

    showConnectionError
  );


  const kataUnsubscribe = onSnapshot(
    collection(db, "kataFixtures"),

    snapshot => {
      kataFixtures = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
      }));

      dataReady.kata = true;

      renderDashboard();
    },

    showConnectionError
  );


  const kumiteUnsubscribe = onSnapshot(
    collection(db, "fixtures"),

    snapshot => {
      kumiteFixtures = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
      }));

      dataReady.kumite = true;

      renderDashboard();
    },

    showConnectionError
  );


  unsubscribers = [
    participantsUnsubscribe,
    kataUnsubscribe,
    kumiteUnsubscribe
  ];

}


// ==================================================
// CLEANUP
// ==================================================

window.addEventListener("beforeunload", () => {
  unsubscribers.forEach(unsubscribe => unsubscribe());
});


// ==================================================
// INITIALIZE
// ==================================================

startLiveListeners();
