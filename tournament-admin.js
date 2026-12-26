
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
  fixtureDocumentId,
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

    collectionName: isKata
      ? "kataFixtures"
      : "fixtures",

    accepts(player) {
      return isKata
        ? player.eventType === "Kata" ||
          player.eventType === "Both"
        : player.eventType === "Kumite" ||
          player.eventType === "Both";
    },

    categoryFor(player) {
      return isKata
        ? `${player.division} | ${player.gender} | Kata`
        : `${player.division} | ${player.gender} | ${player.kumiteCategory}`;
    }
  };


  const container = document.getElementById("fixtureContainer");

  if (!container) {
    console.error("fixtureContainer was not found.");
    return;
  }


  let categories = [];
  let active = null;


  // --------------------------------------------------
  // FIRESTORE REFERENCES
  // --------------------------------------------------

  function fixtureRefFor(category) {
    return doc(
      db,
      config.collectionName,
      fixtureDocumentId(category, eventKey)
    );
  }


  // --------------------------------------------------
  // PLAYER HELPERS
  // --------------------------------------------------

  function resolvePlayer(savedPlayer, players) {

    if (!savedPlayer) return null;

    if (savedPlayer.id) {
      const matched = players.find(
        player => player.id === savedPlayer.id
      );

      if (matched) return matched;
    }

    const matchedByDetails = players.find(player =>
      player.name === savedPlayer.name &&
      (player.academy || "") ===
      (savedPlayer.academy || "")
    );

    return matchedByDetails || savedPlayer;
  }


  function playerOptions(selected, allowBye = false) {

    const selectedId = selected?.id || "";

    return `
      <option value="">Select Player</option>

      ${
        allowBye
          ? `
            <option value="BYE" selected>
              BYE
            </option>
          `
          : ""
      }

      ${
        active.players.map(player => `
          <option
            value="${escapeHtml(player.id)}"
            ${
              player.id === selectedId
                ? "selected"
                : ""
            }
          >
            ${escapeHtml(player.name)}
            — ${escapeHtml(player.academy || "No academy")}
          </option>
        `).join("")
      }
    `;
  }


  // --------------------------------------------------
  // FIXTURE STATUS
  // --------------------------------------------------

  function getSavedStatus(data) {

    if (
      data?.status === "Done" ||
      data?.isDone === true
    ) {
      return "Done";
    }

    if (data?.rounds?.length) {
      return getFixtureStatus(data.rounds).status;
    }

    if (data?.bouts?.some(bout => !!bout.winner)) {
      return "In Progress";
    }

    return "Not Started";
  }


  // --------------------------------------------------
  // LOAD ALL CATEGORIES
  // --------------------------------------------------

  async function loadCategories() {

    container.innerHTML = `
      <h2>Loading ${config.label} categories...</h2>
    `;

    const [
      participantSnapshot,
      fixtureSnapshot
    ] = await Promise.all([

      getDocs(collection(db, "participants")),

      getDocs(collection(db, config.collectionName))

    ]);


    const participants = participantSnapshot.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));


    const grouped = new Map();


    // Only checked-in participants enter new category lists.
    participants

      .filter(player =>
        player.checkedIn === true &&
        config.accepts(player)
      )

      .forEach(player => {

        const category = config.categoryFor(player);

        if (
          !category ||
          category.includes("undefined") ||
          category.includes("null")
        ) {
          return;
        }

        if (!grouped.has(category)) {
          grouped.set(category, []);
        }

        grouped.get(category).push(player);

      });


    // Include categories with saved fixtures.
    const savedFixtures = new Map();

    fixtureSnapshot.docs.forEach(d => {

      const data = d.data();

      if (data.category) {

        savedFixtures.set(data.category, data);

        if (!grouped.has(data.category)) {
          grouped.set(data.category, []);
        }

      }

    });


    categories = [...grouped.keys()]

      .sort((a, b) => a.localeCompare(b))

      .map(category => {

        const players = grouped.get(category);

        const savedData = savedFixtures.get(category);

        return {
          category,
          players,
          playerCount: players.length,
          status: getSavedStatus(savedData)
        };

      });


    renderDashboard();

  }


  // --------------------------------------------------
  // CATEGORY DASHBOARD
  // --------------------------------------------------

  function renderDashboard() {

    container.innerHTML = `

      <div class="stat-card">

        <h2>${config.label} Admin Dashboard</h2>

        <p>
          Total Categories: ${categories.length}
        </p>

        <p>
          Completed:
          ${categories.filter(c => c.status === "Done").length}
        </p>

        <p>
          In Progress:
          ${categories.filter(c => c.status === "In Progress").length}
        </p>


        <div style="
          display:flex;
          gap:10px;
          flex-wrap:wrap;
          margin:20px 0;
        ">

          <input
            type="text"
            id="categorySearch"
            placeholder="Search category..."
            style="
              flex:1;
              min-width:220px;
              padding:12px;
              border-radius:8px;
              border:1px solid #555;
            "
          >

          <button id="searchBtn">
            🔍 Search
          </button>

          <button id="clearSearchBtn">
            Clear
          </button>

          <button id="refreshCategoriesBtn">
            ↻ Refresh
          </button>

        </div>


        <div id="categoryList"></div>

      </div>

    `;


    const searchInput =
      document.getElementById("categorySearch");


    document.getElementById("searchBtn")
      .addEventListener("click", () => {

        renderCategoryList(searchInput.value);

      });


    document.getElementById("clearSearchBtn")
      .addEventListener("click", () => {

        searchInput.value = "";

        renderCategoryList("");

      });


    document.getElementById("refreshCategoriesBtn")
      .addEventListener("click", async () => {

        try {
          await loadCategories();
        } catch (error) {
          alert(error.message);
        }

      });


    searchInput.addEventListener("input", () => {
      renderCategoryList(searchInput.value);
    });


    renderCategoryList("");

  }


  // --------------------------------------------------
  // RENDER CATEGORY LIST
  // --------------------------------------------------

  function renderCategoryList(query = "") {

    const list = document.getElementById("categoryList");

    if (!list) return;

    const term = String(query).trim().toLowerCase();

    const filtered = categories.filter(item =>
      item.category.toLowerCase().includes(term)
    );


    if (!filtered.length) {

      list.innerHTML = `
        <p>No matching categories found.</p>
      `;

      return;

    }


    list.innerHTML = filtered.map((item, index) => {

      const statusColor =
        item.status === "Done"
          ? "#22c55e"
          : item.status === "In Progress"
            ? "#facc15"
            : "#9ca3af";


      return `

        <div class="fixture-card" style="
          background:#111827;
          padding:16px;
          border-radius:12px;
          margin-bottom:14px;
          border:1px solid #374151;
        ">

          <div style="
            display:flex;
            justify-content:space-between;
            align-items:center;
            gap:12px;
            flex-wrap:wrap;
          ">

            <h3>
              ${escapeHtml(item.category)}
            </h3>

            <strong style="color:${statusColor}">
              ${escapeHtml(item.status)}
            </strong>

          </div>


          <p>
            ${item.playerCount} checked-in players
          </p>


          <button data-open-category="${index}">
            Open ${config.label} Admin
          </button>

        </div>

      `;

    }).join("");


    list.querySelectorAll("[data-open-category]")

      .forEach(button => {

        button.addEventListener("click", () => {

          const item =
            filtered[Number(button.dataset.openCategory)];

          openCategory(item.category, item.players);

        });

      });

  }


  // --------------------------------------------------
  // SAVE FIXTURE TO FIRESTORE
  // --------------------------------------------------

  async function writeFixture(rounds, extra = {}) {

    const statusInfo = getFixtureStatus(rounds);

    const oldData = active.data || {};


    const completedAt = statusInfo.isDone

      ? (
          oldData.completedAt ||
          new Date().toISOString()
        )

      : null;


    const update = {

      ...extra,

      category: active.category,

      rounds,

      status: statusInfo.status,

      isDone: statusInfo.isDone,

      finalWinner: statusInfo.finalWinner,

      completedAt,

      updatedAt: new Date().toISOString()

    };


    await setDoc(
      active.fixtureRef,
      update,
      { merge: true }
    );


    active.rounds = rounds;

    active.data = {
      ...oldData,
      ...update
    };

    active.isLocked = !!active.data.isLocked;

  }


  // --------------------------------------------------
  // RENDER TOURNAMENT BRACKET
  // --------------------------------------------------

  function renderAdmin() {

    const rounds = active.rounds;

    const statusInfo = getFixtureStatus(rounds);


    let html = `

      <div class="stat-card">

        <button id="backBtn">
          ← All Categories
        </button>


        <h2 style="margin-top:20px">
          ${escapeHtml(active.category)}
        </h2>


        <p>
          Checked-in Players:
          ${active.players.length}
        </p>


        <p>
          Category Status:

          <strong style="
            color:${
              statusInfo.isDone
                ? "#22c55e"
                : "#facc15"
            }
          ">
            ${escapeHtml(statusInfo.status)}
          </strong>

        </p>


        <p>
          Fixture:
          ${active.isLocked ? "🔒 Locked" : "🔓 Unlocked"}
        </p>

    `;


    if (!rounds.length) {

      html += `
        <p>No fixture has been generated.</p>
      `;

    }


    rounds.forEach((round, roundIndex) => {

      html += `

        <h2 style="
          margin-top:30px;
          color:#facc15;
        ">
          ${escapeHtml(round.roundName)}
        </h2>

      `;


      round.bouts.forEach((bout, boutIndex) => {

        html += `

          <div class="fixture-card" style="
            background:#111827;
            padding:16px;
            border-radius:12px;
            margin-bottom:14px;
            border:1px solid #374151;
          ">

            <h3>
              ${config.label === "Kata" ? "Match" : "Bout"}
              ${boutIndex + 1}
            </h3>

        `;


        // First-round pairing controls.
        if (roundIndex === 0) {

          html += `

            <label>🔴 AKA</label>

            <select
              id="aka-${boutIndex}"
              ${active.isLocked ? "disabled" : ""}
              style="
                width:100%;
                padding:10px;
                margin-top:6px;
              "
            >

              ${playerOptions(bout.aka)}

            </select>


            <br><br>


            <label>🔵 AO</label>

            <select
              id="ao-${boutIndex}"
              ${active.isLocked ? "disabled" : ""}
              style="
                width:100%;
                padding:10px;
                margin-top:6px;
              "
            >

              ${playerOptions(bout.ao, bout.isBye)}

            </select>

          `;

        } else {

          html += `

            <p>
              🔴 AKA:
              ${escapeHtml(
                bout.aka?.name || "Waiting for previous winner"
              )}
            </p>


            <p>
              🔵 AO:
              ${escapeHtml(
                bout.ao?.name ||
                (bout.isBye
                  ? "BYE"
                  : "Waiting for previous winner")
              )}
            </p>

          `;

        }


        // Display winner.
        if (bout.winner) {

          html += `

            <p style="
              color:#22c55e;
              font-weight:bold;
            ">

              ✅ Winner:
              ${escapeHtml(bout.winner.name)}

              ${
                bout.isBye
                  ? "(BYE — automatically advanced)"
                  : `(${escapeHtml(bout.winnerSide || "")})`
              }

            </p>

          `;

        }


        // Only real contests get winner buttons.
        if (
          bout.aka &&
          bout.ao &&
          !bout.isBye &&
          !bout.winner
        ) {

          html += `

            <div style="
              display:flex;
              gap:10px;
              flex-wrap:wrap;
              margin-top:14px;
            ">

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


        html += `
          </div>
        `;

      });

    });


    html += `

      </div>


      <div style="
        display:flex;
        gap:10px;
        flex-wrap:wrap;
        margin-top:20px;
      ">

        <button
          id="savePairingsBtn"
          ${active.isLocked || !rounds.length ? "disabled" : ""}
        >
          💾 Save First-Round Pairings
        </button>


        <button id="lockBtn">
          ${active.isLocked
            ? "🔓 Unlock Fixture"
            : "🔒 Lock Fixture"}
        </button>


        <button
          id="rebuildBtn"
          ${active.isLocked || !active.players.length ? "disabled" : ""}
        >
          🔄 Rebuild Fixture
        </button>

      </div>

    `;


    container.innerHTML = html;


    // Event listeners.
    document.getElementById("backBtn")
      .addEventListener("click", () => {

        active = null;

        renderDashboard();

      });


    document.getElementById("savePairingsBtn")
      .addEventListener("click", saveFirstRound);


    document.getElementById("lockBtn")
      .addEventListener("click", toggleLock);


    document.getElementById("rebuildBtn")
      .addEventListener("click", rebuildFixture);


    container.querySelectorAll("[data-winner]")
      .forEach(button => {

        button.addEventListener("click", () => {

          const [roundIndex, boutIndex, side] =
            button.dataset.winner.split(":");

          selectWinner(
            Number(roundIndex),
            Number(boutIndex),
            side
          );

        });

      });

  }


  // --------------------------------------------------
  // OPEN CATEGORY
  // --------------------------------------------------

  async function openCategory(category, players) {

    container.innerHTML = `
      <h2>Loading fixture...</h2>
    `;


    try {

      const fixtureRef = fixtureRefFor(category);

      const snapshot = await getDoc(fixtureRef);

      const data = snapshot.exists()
        ? snapshot.data()
        : {};


      let rounds = [];


      if (data.rounds?.length) {

        rounds = normalizeRounds(data.rounds);


        rounds.forEach(round => {

          round.bouts.forEach(bout => {

            bout.aka = resolvePlayer(bout.aka, players);

            bout.ao = resolvePlayer(bout.ao, players);

            bout.winner = resolvePlayer(bout.winner, players);

          });

        });


        rounds = normalizeRounds(rounds);

      }

      else if (data.bouts?.length) {

        // Compatibility with older Kata fixtures.
        const firstRound = data.bouts.map(bout => ({

          aka: resolvePlayer(bout.aka, players),

          ao: resolvePlayer(bout.ao, players)

        }));

        rounds = buildRoundsFromFirst(firstRound);

      }

      else {

        // New P.Ed. bracket generation.
        rounds = buildRounds(players);

      }


      if (!rounds.length && !players.length) {

        container.innerHTML = `

          <button id="backEmptyBtn">
            ← All Categories
          </button>

          <h2>
            No checked-in players are available.
          </h2>

        `;


        document.getElementById("backEmptyBtn")
          .addEventListener("click", renderDashboard);

        return;

      }


      active = {

        category,

        players,

        fixtureRef,

        rounds,

        data,

        isLocked: !!data.isLocked

      };


      // Persist new or upgraded bracket.
      await writeFixture(rounds, {

        isLocked: !!data.isLocked,

        createdAt:
          data.createdAt ||
          new Date().toISOString()

      });


      renderAdmin();

    }

    catch (error) {

      console.error(error);

      container.innerHTML = `

        <h2>Error loading category</h2>

        <p>
          ${escapeHtml(error.message)}
        </p>

        <button id="backErrorBtn">
          ← All Categories
        </button>

      `;


      document.getElementById("backErrorBtn")
        .addEventListener("click", renderDashboard);

    }

  }


  // --------------------------------------------------
  // SAVE FIRST-ROUND PAIRINGS
  // --------------------------------------------------

  async function saveFirstRound() {

    if (
      !active ||
      active.isLocked ||
      !active.rounds.length
    ) {
      return;
    }


    try {

      const usedPlayers = new Set();

      const firstRound = [];


      for (
        let index = 0;
        index < active.rounds[0].bouts.length;
        index++
      ) {

        const akaId =
          document.getElementById(`aka-${index}`).value;

        const aoId =
          document.getElementById(`ao-${index}`).value;


        const originalBout = active.rounds[0].bouts[index];

        const selectedBye = aoId === "BYE";


        // Never allow users to shift P.Ed. BYE positions.
        if (originalBout.isBye !== selectedBye) {

          throw new Error(
            "P.Ed. rule: Original BYE positions cannot be changed."
          );

        }


        const aka = active.players.find(
          player => player.id === akaId
        );


        const ao = selectedBye
          ? null
          : active.players.find(player => player.id === aoId);


        if (!aka) {

          throw new Error(
            `Select AKA in bout ${index + 1}.`
          );

        }


        if (!selectedBye && !ao) {

          throw new Error(
            `Select AO in bout ${index + 1}.`
          );

        }


        const currentBoutPlayers = [aka, ao].filter(Boolean);


        for (const player of currentBoutPlayers) {

          if (usedPlayers.has(player.id)) {

            throw new Error(
              `${player.name} is assigned more than once.`
            );

          }

          usedPlayers.add(player.id);

        }


        firstRound.push({
          aka,
          ao
        });

      }


      if (usedPlayers.size !== active.players.length) {

        throw new Error(
          "Every checked-in participant must be assigned exactly once."
        );

      }


      if (!confirm(
        "Save these pairings? Existing results in later rounds will be reset."
      )) {
        return;
      }


      const rounds = buildRoundsFromFirst(firstRound);


      await writeFixture(rounds);


      renderAdmin();

      alert("First-round pairings saved successfully.");

    }


    catch (error) {

      alert(error.message);

    }

  }


  // --------------------------------------------------
  // LOCK / UNLOCK FIXTURE
  // --------------------------------------------------

  async function toggleLock() {

    if (!active) return;


    try {

      const snapshot = await getDoc(active.fixtureRef);

      const latest = snapshot.exists()
        ? snapshot.data()
        : {};


      const newState = !latest.isLocked;


      await setDoc(

        active.fixtureRef,

        {

          isLocked: newState,

          updatedAt: new Date().toISOString()

        },

        { merge: true }

      );


      active.isLocked = newState;

      active.data.isLocked = newState;


      renderAdmin();

    }


    catch (error) {

      alert(
        `Unable to update fixture lock: ${error.message}`
      );

    }

  }


  // --------------------------------------------------
  // REBUILD FIXTURE
  // --------------------------------------------------

  async function rebuildFixture() {

    if (!active || active.isLocked) return;


    if (!confirm(
      "Rebuild this fixture using the P.Ed. elimination method? All existing results in this category will be cleared."
    )) {
      return;
    }


    try {

      const freshSnapshot = await getDocs(
        collection(db, "participants")
      );


      const freshPlayers = freshSnapshot.docs

        .map(d => ({
          id: d.id,
          ...d.data()
        }))

        .filter(player =>

          player.checkedIn === true &&

          config.accepts(player) &&

          config.categoryFor(player) === active.category

        );


      if (!freshPlayers.length) {

        throw new Error(
          "No checked-in participants are available."
        );

      }


      active.players = freshPlayers;

      active.isLocked = false;


      // Regenerate using the P.Ed. Bye allocation.
      const rounds = buildRounds(freshPlayers);


      await writeFixture(rounds, {

        isLocked: false,

        createdAt:
          active.data.createdAt ||
          new Date().toISOString()

      });


      renderAdmin();

      alert(
        "Fixture rebuilt using the P.Ed. elimination method. Previous results were cleared."
      );

    }


    catch (error) {

      alert(
        `Rebuild failed: ${error.message}`
      );

    }

  }


  // --------------------------------------------------
  // SELECT WINNER AND ADVANCE
  // --------------------------------------------------

  async function selectWinner(roundIndex, boutIndex, side) {

    if (!active || active.isLocked) return;


    try {

      // Always read the latest bracket to avoid stale results.
      const snapshot = await getDoc(active.fixtureRef);


      if (!snapshot.exists()) {

        throw new Error("Fixture document not found.");

      }


      const data = snapshot.data();


      if (data.isLocked) {

        active.isLocked = true;

        active.data.isLocked = true;

        renderAdmin();

        throw new Error("This fixture is locked.");

      }


      const rounds = normalizeRounds(data.rounds || []);


      const round = rounds[roundIndex];

      const bout = round?.bouts?.[boutIndex];


      if (!bout) {

        throw new Error("Bout not found.");

      }


      if (!bout.aka || !bout.ao) {

        throw new Error(
          "Both participants must be present."
        );

      }


      if (bout.winner) {

        throw new Error(
          "This bout already has a winner."
        );

      }


      const winner =
        side === "AKA"
          ? bout.aka
          : bout.ao;


      if (!winner) {

        throw new Error(
          "Selected participant was not found."
        );

      }


      // Save the selected winner.
      bout.winner = winner;

      bout.winnerSide = side;

      bout.isBye = false;


      // Advance winner to the next round.
      // Recalculate downstream rounds and clear stale results.
      recomputeDownstream(rounds, roundIndex);


      active.data = data;


      await writeFixture(rounds);


      renderAdmin();


      const status = getFixtureStatus(rounds);


      if (status.isDone) {

        alert(
          `Category completed!\nChampion: ${status.finalWinner?.name || "Winner"}`
        );

      }

    }


    catch (error) {

      alert(
        `Unable to record winner: ${error.message}`
      );

    }

  }


  // --------------------------------------------------
  // INITIALIZE
  // --------------------------------------------------

  try {

    await loadCategories();

  }


  catch (error) {

    console.error(error);

    container.innerHTML = `

      <h2>Unable to load categories</h2>

      <p>
        ${escapeHtml(error.message)}
      </p>

    `;

  }

}
