
// tournament-admin.js

import { db } from "./firebase.js";

import {
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  escapeHtml,
  buildRounds,
  buildRoundsFromFirst,
  normalizeRounds,
  recomputeDownstream,
  getFixtureStatus
} from "./tournament-utils.js";

export async function initTournamentAdmin(eventKey) {
  const isKata = eventKey === "kata";

  const config = {
    label: isKata ? "Kata" : "Kumite",
    fixtureCollection: isKata ? "kataFixtures" : "fixtures",

    categoryFor(player) {
      return isKata
        ? `${player.division} | ${player.gender} | Kata`
        : `${player.division} | ${player.gender} | ${player.kumiteCategory}`;
    },

    accepts(player) {
      return isKata
        ? player.eventType === "Kata" || player.eventType === "Both"
        : player.eventType === "Kumite" || player.eventType === "Both";
    },

    fixtureId(category) {
      const raw = isKata ? `kata_${category}` : category;

      return raw
        .replaceAll("|", "_")
        .replaceAll(" ", "");
    }
  };

  const container = document.getElementById("fixtureContainer");

  if (!container) {
    console.error("fixtureContainer element not found.");
    return;
  }

  let categoryGroups = [];
  let active = null;

  container.innerHTML = "<h2>Loading categories...</h2>";

  function getReference(category) {
    return doc(
      db,
      config.fixtureCollection,
      config.fixtureId(category)
    );
  }

  function resolvePlayer(savedPlayer, players) {
    if (!savedPlayer) return null;

    return players.find(p =>
      savedPlayer.id && p.id === savedPlayer.id
    ) || players.find(p =>
      p.name === savedPlayer.name &&
      p.academy === savedPlayer.academy
    ) || savedPlayer;
  }

  function statusFromData(data) {
    if (!data) return "Not Started";

    if (data.status === "Done" || data.isDone === true) {
      return "Done";
    }

    if (data.rounds?.length) {
      return getFixtureStatus(data.rounds).status;
    }

    if (data.bouts?.some(b => b.winner)) {
      return "In Progress";
    }

    return "Not Started";
  }

  async function loadCategories() {
    const snapshot = await getDocs(collection(db, "participants"));

    const participants = snapshot.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));

    const groups = new Map();

    participants
      .filter(player =>
        player.checkedIn === true &&
        config.accepts(player)
      )
      .forEach(player => {
        const category = config.categoryFor(player);

        if (!category || category.includes("undefined")) return;

        if (!groups.has(category)) {
          groups.set(category, []);
        }

        groups.get(category).push(player);
      });

    const names = [...groups.keys()].sort((a, b) =>
      a.localeCompare(b)
    );

    categoryGroups = await Promise.all(
      names.map(async category => {
        const fixtureRef = getReference(category);
        const fixtureSnap = await getDoc(fixtureRef);

        const data = fixtureSnap.exists()
          ? fixtureSnap.data()
          : null;

        return {
          category,
          players: groups.get(category),
          status: statusFromData(data),
          fixtureExists: !!data
        };
      })
    );

    renderDashboard();
  }

  function renderDashboard() {
    container.innerHTML = `
      <div class="stat-card">
        <h2>${config.label} Categories</h2>

        <p>
          ${categoryGroups.length} available categories
          · ${categoryGroups.filter(c => c.status === "Done").length} completed
        </p>

        <div style="display:flex;gap:10px;flex-wrap:wrap;margin:20px 0">
          <input
            type="text"
            id="categorySearch"
            placeholder="Search division, gender or category..."
            style="flex:1;min-width:220px;padding:12px;border-radius:8px"
          >

          <button id="searchBtn">🔍 Search</button>
          <button id="clearSearchBtn">Clear</button>
        </div>

        <div id="categoryList"></div>
      </div>
    `;

    const searchInput = document.getElementById("categorySearch");

    document.getElementById("searchBtn").addEventListener("click", () => {
      renderCategoryResults(searchInput.value);
    });

    document.getElementById("clearSearchBtn").addEventListener("click", () => {
      searchInput.value = "";
      renderCategoryResults("");
    });

    searchInput.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        renderCategoryResults(searchInput.value);
      }
    });

    renderCategoryResults("");
  }

  function renderCategoryResults(query) {
    const list = document.getElementById("categoryList");
    const normalizedQuery = query.trim().toLowerCase();

    const filtered = categoryGroups.filter(item =>
      item.category.toLowerCase().includes(normalizedQuery)
    );

    if (!filtered.length) {
      list.innerHTML = "<p>No matching categories found.</p>";
      return;
    }

    list.innerHTML = filtered.map((item, index) => {
      const statusColor = item.status === "Done"
        ? "#22c55e"
        : item.status === "In Progress"
          ? "#facc15"
          : "#9ca3af";

      return `
        <div class="fixture-card"
          style="
            background:#111827;
            padding:16px;
            border-radius:12px;
            margin-bottom:14px;
            border:1px solid #374151;
          ">

          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <h3>${escapeHtml(item.category)}</h3>

            <strong style="color:${statusColor}">
              ${escapeHtml(item.status)}
            </strong>
          </div>

          <p>${item.players.length} checked-in players</p>

          <button data-open-category="${index}">
            Open ${config.label} Admin
          </button>
        </div>
      `;
    }).join("");

    list.querySelectorAll("[data-open-category]").forEach(button => {
      button.addEventListener("click", () => {
        const item = filtered[Number(button.dataset.openCategory)];
        openCategory(item.category, item.players);
      });
    });
  }

  async function saveFixture(rounds, extra = {}) {
    const fixtureRef = active.fixtureRef;
    const oldData = active.data || {};
    const statusData = getFixtureStatus(rounds);

    const completedAt = statusData.isDone
      ? (oldData.completedAt || new Date().toISOString())
      : null;

    const updatedData = {
      category: active.category,
      rounds,
      status: statusData.status,
      isDone: statusData.isDone,
      finalWinner: statusData.finalWinner,
      completedAt,
      updatedAt: new Date().toISOString(),
      ...extra
    };

    await setDoc(fixtureRef, updatedData, { merge: true });

    active.rounds = rounds;
    active.data = {
      ...oldData,
      ...updatedData
    };

    active.isLocked = !!active.data.isLocked;
  }

  function renderPlayerOptions(selectedPlayer, allowBye) {
    const selectedId = selectedPlayer?.id || "";

    return `
      <option value="">Select Player</option>

      ${allowBye ? `
        <option value="BYE" ${!selectedPlayer ? "selected" : ""}>
          BYE
        </option>
      ` : ""}

      ${active.players.map(player => `
        <option
          value="${escapeHtml(player.id)}"
          ${player.id === selectedId ? "selected" : ""}
        >
          ${escapeHtml(player.name)}
          — ${escapeHtml(player.academy || "No academy")}
        </option>
      `).join("")}
    `;
  }

  function renderAdmin() {
    const rounds = active.rounds;
    const statusData = getFixtureStatus(rounds);

    let html = `
      <div class="stat-card">

        <button id="backBtn">← All Categories</button>

        <h2 style="margin-top:20px">
          ${escapeHtml(active.category)}
        </h2>

        <p>
          Players: ${active.players.length}
          · Status:
          <strong style="color:${statusData.isDone ? "#22c55e" : "#facc15"}">
            ${escapeHtml(statusData.status)}
          </strong>
        </p>

        <p>
          Fixture:
          ${active.isLocked ? "🔒 Locked" : "🔓 Unlocked"}
        </p>
    `;

    rounds.forEach((round, roundIndex) => {
      html += `
        <h2 style="margin-top:30px;color:#facc15">
          ${escapeHtml(round.roundName)}
        </h2>
      `;

      round.bouts.forEach((bout, boutIndex) => {
        html += `
          <div class="fixture-card"
            style="
              background:#111827;
              padding:16px;
              border-radius:12px;
              margin-bottom:14px;
              border:1px solid #374151;
            ">

            <h3>${config.label === "Kata" ? "Match" : "Bout"} ${boutIndex + 1}</h3>
        `;

        if (roundIndex === 0) {
          html += `
            <label>🔴 AKA</label>

            <select
              id="aka-${boutIndex}"
              ${active.isLocked ? "disabled" : ""}
              style="width:100%;padding:10px;margin-top:6px"
            >
              ${renderPlayerOptions(bout.aka, false)}
            </select>

            <br><br>

            <label>🔵 AO</label>

            <select
              id="ao-${boutIndex}"
              ${active.isLocked ? "disabled" : ""}
              style="width:100%;padding:10px;margin-top:6px"
            >
              ${renderPlayerOptions(bout.ao, true)}
            </select>
          `;
        } else {
          html += `
            <p>🔴 AKA: ${escapeHtml(bout.aka?.name || "Waiting for previous winner")}</p>
            <p>🔵 AO: ${escapeHtml(bout.ao?.name || (bout.isBye ? "BYE" : "Waiting for previous winner"))}</p>
          `;
        }

        if (bout.winner) {
          html += `
            <p style="color:#22c55e;font-weight:bold">
              ✅ Winner: ${escapeHtml(bout.winner.name)}
              ${bout.isBye ? "(BYE — automatically advanced)" : `(${escapeHtml(bout.winnerSide || "")})`}
            </p>
          `;
        }

        if (bout.aka && bout.ao && !bout.isBye) {
          html += `
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">
              <button
                data-winner="${roundIndex}:${boutIndex}:AKA"
                ${active.isLocked ? "disabled" : ""}
              >
                🔴 AKA Wins
              </button>

              <button
                data-winner="${roundIndex}:${boutIndex}:AO"
                ${active.isLocked ? "disabled" : ""}
              >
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

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px">

        <button id="savePairingsBtn" ${active.isLocked ? "disabled" : ""}>
          💾 Save First-Round Pairings
        </button>

        <button id="lockBtn">
          ${active.isLocked ? "🔓 Unlock Fixture" : "🔒 Lock Fixture"}
        </button>

        <button id="rebuildBtn" ${active.isLocked ? "disabled" : ""}>
          🔄 Rebuild Fixture
        </button>
      </div>
    `;

    container.innerHTML = html;

    document.getElementById("backBtn").addEventListener("click", () => {
      active = null;
      renderDashboard();
    });

    document.getElementById("savePairingsBtn")
      .addEventListener("click", saveFirstRound);

    document.getElementById("lockBtn")
      .addEventListener("click", toggleLock);

    document.getElementById("rebuildBtn")
      .addEventListener("click", rebuildFixture);

    container.querySelectorAll("[data-winner]").forEach(button => {
      button.addEventListener("click", () => {
        const [roundIndex, boutIndex, side] =
          button.dataset.winner.split(":");

        selectWinner(Number(roundIndex), Number(boutIndex), side);
      });
    });
  }

  async function openCategory(category, players) {
    container.innerHTML = "<h2>Loading fixture...</h2>";

    try {
      const fixtureRef = getReference(category);
      const fixtureSnap = await getDoc(fixtureRef);

      let data = fixtureSnap.exists() ? fixtureSnap.data() : {};
      let rounds = [];

      if (data.rounds?.length) {
        rounds = normalizeRounds(data.rounds);

        // Resolve saved player objects against current participants.
        rounds.forEach(round => {
          round.bouts.forEach(bout => {
            bout.aka = resolvePlayer(bout.aka, players);
            bout.ao = resolvePlayer(bout.ao, players);
            bout.winner = resolvePlayer(bout.winner, players);
          });
        });

        rounds = normalizeRounds(rounds);
      } else if (data.bouts?.length) {
        // Upgrade old Kata documents that stored a simple bouts array.
        const firstRound = data.bouts.map(bout => ({
          aka: resolvePlayer(bout.aka, players),
          ao: resolvePlayer(bout.ao, players),
          winner: resolvePlayer(bout.winner, players),
          winnerSide: bout.winnerSide || null
        }));

        rounds = buildRoundsFromFirst(firstRound);
      } else {
        rounds = buildRounds(players);
      }

      active = {
        category,
        players,
        fixtureRef,
        rounds,
        data,
        isLocked: !!data.isLocked
      };

      const statusData = getFixtureStatus(rounds);

      await setDoc(fixtureRef, {
        category,
        rounds,
        status: statusData.status,
        isDone: statusData.isDone,
        finalWinner: statusData.finalWinner,
        completedAt: statusData.isDone
          ? (data.completedAt || new Date().toISOString())
          : null,
        isLocked: !!data.isLocked,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }, { merge: true });

      const refreshed = await getDoc(fixtureRef);
      active.data = refreshed.data();

      renderAdmin();

    } catch (error) {
      console.error(error);
      container.innerHTML = `
        <h2>Error loading category</h2>
        <p>${escapeHtml(error.message)}</p>
        <button id="backToCategories">Back to Categories</button>
      `;

      document.getElementById("backToCategories")
        ?.addEventListener("click", renderDashboard);
    }
  }

  async function saveFirstRound() {
    if (!active || active.isLocked) return;

    try {
      const used = new Set();
      const firstRound = [];

      for (let i = 0; i < active.rounds[0].bouts.length; i++) {
        const akaId = document.getElementById(`aka-${i}`).value;
        const aoId = document.getElementById(`ao-${i}`).value;

        const aka = active.players.find(p => p.id === akaId);
        const ao = aoId === "BYE"
          ? null
          : active.players.find(p => p.id === aoId);

        if (!aka) {
          throw new Error(`Select AKA for ${config.label} match ${i + 1}.`);
        }

        for (const player of [aka, ao].filter(Boolean)) {
          if (used.has(player.id)) {
            throw new Error(`${player.name} is assigned more than once.`);
          }

          used.add(player.id);
        }

        firstRound.push({ aka, ao });
      }

      if (used.size !== active.players.length) {
        throw new Error(
          "Every checked-in player must be assigned exactly once. " +
          "Use Rebuild Fixture if the participant list has changed."
        );
      }

      const rounds = buildRoundsFromFirst(firstRound);

      await saveFixture(rounds);
      renderAdmin();

      alert("Pairings saved. All later rounds have been reset.");

    } catch (error) {
      alert(error.message);
    }
  }

  async function toggleLock() {
    if (!active) return;

    try {
      const newState = !active.isLocked;

      await setDoc(active.fixtureRef, {
        isLocked: newState,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      active.isLocked = newState;
      active.data.isLocked = newState;

      renderAdmin();

    } catch (error) {
      alert(`Unable to update lock: ${error.message}`);
    }
  }

  async function rebuildFixture() {
    if (!active || active.isLocked) return;

    const yes = confirm(
      "Rebuild this fixture? All existing pairings and results will be replaced."
    );

    if (!yes) return;

    try {
      const freshSnapshot = await getDocs(collection(db, "participants"));

      const freshPlayers = freshSnapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(player =>
          player.checkedIn === true &&
          config.accepts(player) &&
          config.categoryFor(player) === active.category
        );

      if (!freshPlayers.length) {
        throw new Error("No checked-in players are available in this category.");
      }

      active.players = freshPlayers;

      const rounds = buildRounds(freshPlayers);

      active.isLocked = false;

      await saveFixture(rounds, {
        isLocked: false,
        createdAt: active.data.createdAt || new Date().toISOString()
      });

      renderAdmin();
      alert("Fixture rebuilt successfully.");

    } catch (error) {
      alert(`Rebuild failed: ${error.message}`);
    }
  }

  async function selectWinner(roundIndex, boutIndex, side) {
    if (!active || active.isLocked) return;

    try {
      const latestSnap = await getDoc(active.fixtureRef);

      if (!latestSnap.exists()) {
        throw new Error("Fixture document not found.");
      }

      const latestData = latestSnap.data();

      if (latestData.isLocked) {
        active.isLocked = true;
        active.data.isLocked = true;
        renderAdmin();
        throw new Error("This fixture is locked.");
      }

      const rounds = normalizeRounds(latestData.rounds || []);
      const bout = rounds[roundIndex]?.bouts?.[boutIndex];

      if (!bout) throw new Error("Bout not found.");

      if (!bout.aka || !bout.ao) {
        throw new Error("Both players must be present to select a winner.");
      }

      const winner = side === "AKA" ? bout.aka : bout.ao;

      if (!winner) throw new Error("Selected player was not found.");

      bout.winner = winner;
      bout.winnerSide = side;
      bout.isBye = false;

      // Populate next round and automatically advance structural BYEs.
      recomputeDownstream(rounds, roundIndex);

      active.data = latestData;

      await saveFixture(rounds);

      renderAdmin();

    } catch (error) {
      alert(`Unable to record winner: ${error.message}`);
    }
  }

  try {
    await loadCategories();
  } catch (error) {
    console.error(error);
    container.innerHTML = `
      <h2>Unable to load categories</h2>
      <p>${escapeHtml(error.message)}</p>
    `;
  }
}
