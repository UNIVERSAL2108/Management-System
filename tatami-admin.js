import { db } from "./firebase.js";

import {
  collection,
  addDoc,
  getDocs,
  doc,
  setDoc,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);

let selectedTournament = null;
let tournaments = [];

function message(id, text) {
  $(id).textContent = text;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

async function loadTournaments() {
  const snapshot = await getDocs(collection(db, "tournaments"));

  tournaments = snapshot.docs.map(item => ({
    id: item.id,
    ...item.data()
  }));

  const select = $("tournamentSelect");
  select.replaceChildren(new Option("Select tournament", ""));

  tournaments.sort((a, b) =>
    String(a.name).localeCompare(String(b.name))
  );

  tournaments.forEach(tournament => {
    select.add(new Option(
      `${tournament.name}${tournament.date ? " — " + tournament.date : ""}`,
      tournament.id
    ));
  });

  if (!tournaments.length) {
    $("tatamiList").textContent = "Create a tournament to get started.";
  }
}

async function createTournament() {
  const name = $("tournamentName").value.trim();
  const date = $("tournamentDate").value;

  if (!name) {
    message("tournamentMessage", "Enter a tournament name.");
    return;
  }

  const button = $("createTournamentBtn");
  button.disabled = true;

  try {
    const ref = await addDoc(collection(db, "tournaments"), {
      name,
      date: date || null,
      status: "active",
      createdAt: serverTimestamp()
    });

    $("tournamentName").value = "";
    $("tournamentDate").value = "";

    await loadTournaments();
    $("tournamentSelect").value = ref.id;
    await selectTournament(ref.id);

    message("tournamentMessage", "Tournament created successfully.");
  } catch (error) {
    console.error(error);
    message("tournamentMessage", `Creation failed: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function selectTournament(id) {
  selectedTournament = id || null;
  $("addTatamiBtn").disabled = !id;
  $("pairingOutput").replaceChildren();

  if (!id) {
    $("tatamiList").textContent = "Select a tournament.";
    return;
  }

  await loadTatamis();
}

async function loadTatamis() {
  if (!selectedTournament) return;

  const tatamisRef = collection(
    db,
    "tournaments",
    selectedTournament,
    "tatamis"
  );

  const snapshot = await getDocs(tatamisRef);
  const container = $("tatamiList");
  container.replaceChildren();

  if (snapshot.empty) {
    container.textContent = "No tatamis created yet.";
    return;
  }

  snapshot.docs.forEach(item => {
    const tatami = item.data();

    const card = document.createElement("article");
    card.className = "tatami-card";

    const heading = document.createElement("h3");
    heading.textContent = tatami.name || "Unnamed Tatami";

    const id = document.createElement("p");
    id.className = "muted";
    id.textContent = `ID: ${item.id}`;

    const button = document.createElement("button");
    button.textContent = "Generate Pairing QR";

    button.addEventListener("click", () => {
      generatePairingQR(item.id, tatami.name);
    });

    card.append(heading, id, button);
    container.append(card);
  });
}

async function addTatami() {
  if (!selectedTournament) return;

  const name = $("tatamiName").value.trim();

  if (!name) {
    message("tatamiMessage", "Enter a tatami name.");
    return;
  }

  const button = $("addTatamiBtn");
  button.disabled = true;

  try {
    const existing = await getDocs(
      collection(db, "tournaments", selectedTournament, "tatamis")
    );

    const duplicate = existing.docs.some(item =>
      String(item.data().name).toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      throw new Error("A tatami with this name already exists.");
    }

    await addDoc(
      collection(db, "tournaments", selectedTournament, "tatamis"),
      {
        name,
        status: "active",
        createdAt: serverTimestamp()
      }
    );

    $("tatamiName").value = "";
    message("tatamiMessage", `${name} created.`);
    await loadTatamis();
  } catch (error) {
    console.error(error);
    message("tatamiMessage", `Could not add tatami: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function generatePairingQR(tatamiId, tatamiName) {
  if (!selectedTournament) return;

  const output = $("pairingOutput");
  output.replaceChildren();

  try {
    // Random, unguessable pairing identifier.
    const pairingId = crypto.randomUUID();

    await setDoc(doc(db, "scannerPairings", pairingId), {
      tournamentId: selectedTournament,
      tatamiId,
      tatamiName,
      active: true,
      createdAt: serverTimestamp()
    });

    const payload = JSON.stringify({
      type: "AURATECH_TATAMI_PAIR",
      pairingId
    });

    const heading = document.createElement("h3");
    heading.textContent = `Pairing QR — ${tatamiName}`;

    const qr = document.createElement("div");
    qr.className = "qr-output";

    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = "Scan this QR from the Kumite Scanner page.";

    output.append(heading, qr, note);

    new QRCode(qr, {
      text: payload,
      width: 240,
      height: 240,
      correctLevel: QRCode.CorrectLevel.H
    });
  } catch (error) {
    console.error(error);
    output.textContent = `QR generation failed: ${error.message}`;
  }
}

$("createTournamentBtn").addEventListener("click", createTournament);
$("addTatamiBtn").addEventListener("click", addTatami);
$("tournamentSelect").addEventListener("change", event => {
  selectTournament(event.target.value);
});

loadTournaments().catch(error => {
  console.error(error);
  message("tournamentMessage", `Unable to load tournaments: ${error.message}`);
});
