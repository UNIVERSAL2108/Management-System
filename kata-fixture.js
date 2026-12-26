
import { db } from "./firebase.js";
import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const container = document.getElementById("fixtureContainer");
const category = new URLSearchParams(location.search).get("category") || "";

const fixtureId = `kata_${category}`
  .replaceAll("|", "_")
  .replaceAll(" ", "");

function esc(value = "") {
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
    const fixtureRef = doc(db, "kataFixtures", fixtureId);
    const snap = await getDoc(fixtureRef);

    if (!snap.exists()) {
      container.innerHTML = `
        <h2>Kata fixture not generated yet.</h2>
        <p>Open the Kata Admin Panel for this category first.</p>
      `;
      return;
    }

    const data = snap.data();
    const bouts = data.bouts || [];

    if (!bouts.length) {
      container.innerHTML = "<h2>No matches found in this fixture.</h2>";
      return;
    }

    let html = `
      <div class="stat-card">
        <h2>${esc(category)}</h2>
        <p>Total Matches: ${bouts.length}</p>
        <p>Status: ${data.isLocked ? "🔒 Locked" : "Draft"}</p>
    `;

    bouts.forEach((bout, index) => {
      html += `
        <div class="fixture-card"
          style="background:#111827;padding:18px;border-radius:14px;
          margin-bottom:14px;border:1px solid #374151">

          <h3>Match ${index + 1}</h3>

          <p style="font-size:18px">
            🔴 AKA: ${esc(bout.aka?.name || "—")}
          </p>

          <p style="font-size:18px">
            🔵 AO: ${esc(bout.ao?.name || "BYE")}
          </p>
        </div>
      `;
    });

    html += "</div>";
    container.innerHTML = html;

  } catch (error) {
    console.error(error);
    container.textContent = `Error loading Kata fixture: ${error.message}`;
  }
}

loadFixture();
