
// public-fixture.js

import { db } from "./firebase.js";

import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  escapeHtml,
  getFixtureStatus
} from "./tournament-utils.js";

export async function loadPublicFixture(eventKey) {
  const isKata = eventKey === "kata";
  const collectionName = isKata ? "kataFixtures" : "fixtures";
  const eventName = isKata ? "Kata" : "Kumite";

  const container = document.getElementById("fixtureContainer");

  if (!container) {
    console.error("fixtureContainer element not found.");
    return;
  }

  const category = new URLSearchParams(location.search).get("category");

  if (!category) {
    container.innerHTML = "<h2>Category missing from fixture URL.</h2>";
    return;
  }

  const rawId = isKata ? `kata_${category}` : category;

  const fixtureId = rawId
    .replaceAll("|", "_")
    .replaceAll(" ", "");

  container.innerHTML = "<h2>Loading bout sheet...</h2>";

  try {
    const fixtureRef = doc(db, collectionName, fixtureId);
    const snapshot = await getDoc(fixtureRef);

    if (!snapshot.exists()) {
      container.innerHTML = `
        <h2>${eventName} fixture not published yet.</h2>
        <p>The admin team has not generated this category's bout sheet.</p>
      `;
      return;
    }

    const data = snapshot.data();

    let rounds = data.rounds || [];

    // Read older Kata documents until they are upgraded by the admin panel.
    if (!rounds.length && data.bouts?.length) {
      rounds = [{
        roundName: "Matches",
        bouts: data.bouts
      }];
    }

    if (!rounds.length) {
      container.innerHTML = `
        <h2>${eventName} fixture not generated yet.</h2>
        <p>The bout sheet will appear here after the admin team generates it.</p>
      `;
      return;
    }

    const statusData = getFixtureStatus(rounds);

    const status = data.status ||
      (data.isDone ? "Done" : statusData.status);

    const finalWinner = data.finalWinner || statusData.finalWinner;

    let html = `
      <div class="stat-card">

        <h2>${escapeHtml(category)}</h2>

        <div style="
          display:flex;
          justify-content:space-between;
          gap:12px;
          flex-wrap:wrap;
          margin:15px 0;
        ">
          <strong>${eventName} Bout Sheet</strong>

          <strong style="color:${status === "Done" ? "#22c55e" : "#facc15"}">
            ${status === "Done" ? "✅ DONE" : escapeHtml(status)}
          </strong>
        </div>
    `;

    rounds.forEach((round, roundIndex) => {
      html += `
        <h2 style="margin-top:30px;color:#facc15">
          ${escapeHtml(round.roundName || `Round ${roundIndex + 1}`)}
        </h2>
      `;

      round.bouts.forEach((bout, boutIndex) => {
        const akaName = bout.aka?.name || "Waiting for previous winner";
        const aoName = bout.ao?.name || (
          bout.isBye || (roundIndex === 0 && bout.aka)
            ? "BYE"
            : "Waiting for previous winner"
        );

        html += `
          <div class="fixture-card"
            style="
              background:#111827;
              padding:18px;
              border-radius:14px;
              margin-bottom:14px;
              border:1px solid #374151;
            ">

            <h3>${isKata ? "Match" : "Bout"} ${boutIndex + 1}</h3>

            <p style="font-size:17px">
              🔴 AKA: ${escapeHtml(akaName)}
            </p>

            <p style="font-size:17px">
              🔵 AO: ${escapeHtml(aoName)}
            </p>

            ${
              bout.winner
                ? `
                  <p style="color:#22c55e;font-weight:bold">
                    ✅ Winner: ${escapeHtml(bout.winner.name)}
                    ${bout.isBye ? "(BYE)" : ""}
                  </p>
                `
                : ""
            }

          </div>
        `;
      });
    });

    if (status === "Done" && finalWinner) {
      html += `
        <div style="
          margin-top:20px;
          padding:18px;
          border-radius:12px;
          border:1px solid #22c55e;
          background:#10251b;
        ">
          <h2 style="color:#22c55e">🏆 Category Completed</h2>
          <p>Champion: <strong>${escapeHtml(finalWinner.name)}</strong></p>
        </div>
      `;
    }

    html += "</div>";
    container.innerHTML = html;

  } catch (error) {
    console.error(error);

    container.innerHTML = `
      <h2>Error loading ${eventName} fixture</h2>
      <p>${escapeHtml(error.message)}</p>
    `;
  }
}
