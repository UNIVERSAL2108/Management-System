
// public-fixture.js

import { db } from "./firebase.js";

import {
  doc,
  getDoc,
  collection,
  getDocs,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  escapeHtml,
  fixtureDocumentId,
  getFixtureStatus
} from "./tournament-utils.js";


export async function loadPublicFixture(eventKey) {

  const isKata = eventKey === "kata";

  const eventName = isKata ? "Kata" : "Kumite";

  const collectionName = isKata
    ? "kataFixtures"
    : "fixtures";


  const container = document.getElementById("fixtureContainer");

  if (!container) {
    console.error("fixtureContainer not found.");
    return;
  }


  const params = new URLSearchParams(location.search);

  const category = params.get("category");


  if (!category) {

    container.innerHTML = `
      <h2>Category missing from fixture URL.</h2>
      <p>Please open this fixture from the category list.</p>
    `;

    return;
  }


  container.innerHTML = `
    <h2>Loading ${eventName} fixture...</h2>
  `;


  // Normalize category names for fallback matching.
  function normalizeCategory(value) {

    return String(value || "")
      .trim()
      .replace(/\s*\|\s*/g, "|")
      .replace(/\s+/g, " ")
      .toLowerCase();

  }


  // --------------------------------------------------
  // FIND THE FIXTURE DOCUMENT
  // --------------------------------------------------

  try {

    const expectedId = fixtureDocumentId(category, eventKey);

    let fixtureRef = doc(
      db,
      collectionName,
      expectedId
    );


    // First try the standard document ID.
    let snapshot = await getDoc(fixtureRef);


    // If not found, search using the stored category field.
    if (!snapshot.exists()) {

      console.warn(
        "Standard fixture ID not found. Searching by category field...",
        {
          category,
          expectedId
        }
      );


      const allFixtures = await getDocs(
        collection(db, collectionName)
      );


      const targetCategory = normalizeCategory(category);


      const matchingDoc = allFixtures.docs.find(d => {

        const savedData = d.data();

        return normalizeCategory(savedData.category) ===
          targetCategory;

      });


      if (matchingDoc) {

        fixtureRef = matchingDoc.ref;

        snapshot = matchingDoc;

        console.log(
          "Fixture found using category fallback:",
          matchingDoc.id
        );

      }

    }


    // No fixture found.
    if (!snapshot.exists()) {

      console.error("Fixture document not found.", {
        collection: collectionName,
        requestedCategory: category,
        expectedDocumentId: expectedId
      });


      container.innerHTML = `

        <div class="stat-card">

          <h2>${eventName} fixture not found.</h2>

          <p>
            Category:
            <strong>${escapeHtml(category)}</strong>
          </p>

          <p>
            Expected document ID:
            <code>${escapeHtml(expectedId)}</code>
          </p>

          <p>
            The public page could not find the fixture saved by
            the admin panel.
          </p>

        </div>

      `;

      return;
    }


    // --------------------------------------------------
    // RENDER FIXTURE
    // --------------------------------------------------

    function renderFixture(data) {

      let rounds = data.rounds || [];


      // Compatibility with older Kata documents.
      if (!rounds.length && data.bouts?.length) {

        rounds = [{

          roundName: "Matches",

          bouts: data.bouts

        }];

      }


      if (!rounds.length) {

        container.innerHTML = `

          <div class="stat-card">

            <h2>${escapeHtml(category)}</h2>

            <p>
              The ${eventName} fixture has no saved rounds yet.
            </p>

          </div>

        `;

        return;

      }


      const calculatedStatus = getFixtureStatus(rounds);


      const status = data.status ||
        (
          data.isDone
            ? "Done"
            : calculatedStatus.status
        );


      const champion = data.finalWinner ||
        calculatedStatus.finalWinner;


      let totalBouts = 0;

      let completedBouts = 0;


      rounds.forEach(round => {

        round.bouts.forEach(bout => {

          totalBouts++;

          if (bout.winner) {
            completedBouts++;
          }

        });

      });


      let html = `

        <div class="stat-card">

          <h2>${escapeHtml(category)}</h2>


          <div style="
            display:flex;
            justify-content:space-between;
            align-items:center;
            gap:12px;
            flex-wrap:wrap;
            margin:15px 0;
          ">

            <strong>
              🥋 ${eventName} Bout Sheet
            </strong>


            <strong style="
              color:${
                status === "Done"
                  ? "#22c55e"
                  : status === "In Progress"
                    ? "#facc15"
                    : "#9ca3af"
              };
            ">

              ${
                status === "Done"
                  ? "✅ DONE"
                  : escapeHtml(status)
              }

            </strong>

          </div>


          <p>
            Completed bouts:
            ${completedBouts} / ${totalBouts}
          </p>


          <hr>

      `;


      // --------------------------------------------------
      // DISPLAY ALL ROUNDS
      // --------------------------------------------------

      rounds.forEach((round, roundIndex) => {

        html += `

          <h2 style="
            margin-top:30px;
            color:#facc15;
          ">

            ${escapeHtml(
              round.roundName ||
              `Round ${roundIndex + 1}`
            )}

          </h2>

        `;


        round.bouts.forEach((bout, boutIndex) => {

          const akaName = bout.aka?.name ||
            "Waiting for previous winner";


          let aoName = bout.ao?.name ||
            "Waiting for previous winner";


          if (
            bout.isBye ||
            (roundIndex === 0 && bout.aka && !bout.ao)
          ) {

            aoName = "BYE";

          }


          html += `

            <div class="fixture-card" style="

              background:#111827;

              padding:18px;

              border-radius:14px;

              margin-bottom:14px;

              border:1px solid #374151;

            ">

              <h3>

                ${
                  isKata
                    ? "Match"
                    : "Bout"
                }

                ${boutIndex + 1}

              </h3>


              <p style="font-size:17px">

                🔴 AKA:
                ${escapeHtml(akaName)}

              </p>


              <p style="font-size:17px">

                🔵 AO:
                ${escapeHtml(aoName)}

              </p>


              ${
                bout.winner

                  ? `

                    <p style="
                      color:#22c55e;
                      font-weight:bold;
                    ">

                      ✅ Winner:
                      ${escapeHtml(bout.winner.name)}

                      ${
                        bout.isBye
                          ? "(BYE — automatically advanced)"
                          : ""
                      }

                    </p>

                  `

                  : ""

              }

            </div>

          `;

        });

      });


      // --------------------------------------------------
      // DISPLAY CHAMPION
      // --------------------------------------------------

      if (status === "Done" && champion) {

        html += `

          <div style="

            margin-top:20px;

            padding:20px;

            border:1px solid #22c55e;

            border-radius:12px;

            background:#10251b;

          ">

            <h2 style="color:#22c55e">

              🏆 Category Completed

            </h2>


            <p style="font-size:18px">

              Champion:

              <strong>
                ${escapeHtml(champion.name)}
              </strong>

            </p>

          </div>

        `;

      }


      html += "</div>";

      container.innerHTML = html;

    }


    // --------------------------------------------------
    // LIVE FIRESTORE UPDATES
    // --------------------------------------------------

    const unsubscribe = onSnapshot(

      fixtureRef,

      updatedSnapshot => {

        if (!updatedSnapshot.exists()) {

          container.innerHTML = `
            <h2>Fixture document was removed.</h2>
          `;

          return;

        }


        renderFixture(updatedSnapshot.data());

      },


      error => {

        console.error("Fixture listener error:", error);

        container.innerHTML = `

          <h2>Unable to load ${eventName} fixture.</h2>

          <p>${escapeHtml(error.message)}</p>

        `;

      }

    );


    window.addEventListener(
      "beforeunload",
      unsubscribe,
      { once: true }
    );


  }


  catch (error) {

    console.error("Public fixture error:", error);

    container.innerHTML = `

      <h2>Error loading ${eventName} fixture.</h2>

      <p>${escapeHtml(error.message)}</p>

    `;

  }

}
