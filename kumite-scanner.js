import { db } from "./firebase.js";

import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);
const STORAGE_KEY = "auratech_kumite_pairing_v1";

let scanner;
let pairedDevice = null;
let selectedSide = "AKA";
let pendingParticipant = null;
let scanBusy = false;

function setMessage(text) {
  $("scannerMessage").textContent = text;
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

function setSide(side) {
  selectedSide = side;
  $("akaBtn").classList.toggle("active", side === "AKA");
  $("aoBtn").classList.toggle("active", side === "AO");
  pendingParticipant = null;
  $("confirmParticipantBtn").disabled = true;
  $("participantPreview").textContent = "Scan a participant QR code.";
}

function renderMatch(data) {
  const aka = data.aka;
  const ao = data.ao;

  $("akaCurrent").textContent =
    `🔴 AKA: ${aka?.name || "Not assigned"}`;

  $("aoCurrent").textContent =
    `🔵 AO: ${ao?.name || "Not assigned"}`;
}

async function loadCurrentMatch() {
  const ref = doc(db, "tatamiMatches", pairedDevice.tatamiId);
  const snapshot = await getDoc(ref);

  if (snapshot.exists()) {
    const data = snapshot.data();

    // Do not display a match belonging to a different tournament.
    if (data.tournamentId !== pairedDevice.tournamentId) {
      throw new Error("Tatami data does not match this tournament.");
    }

    renderMatch(data);
  } else {
    renderMatch({});
  }
}

async function pairDevice(pairingId) {
  const snapshot = await getDoc(doc(db, "scannerPairings", pairingId));

  if (!snapshot.exists() || snapshot.data().active !== true) {
    throw new Error("This pairing QR is invalid or has been deactivated.");
  }

  const data = snapshot.data();

  pairedDevice = {
    pairingId,
    tournamentId: data.tournamentId,
    tatamiId: data.tatamiId,
    tatamiName: data.tatamiName
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(pairedDevice));

  $("pairingStatus").textContent =
    `PAIRED · ${data.tatamiName}`;

  $("pairingStatus").classList.add("paired");

  $("pairingInfo").innerHTML = `
    <h2>Device successfully paired</h2>
    <p><strong>Tatami:</strong> ${escapeHTML(data.tatamiName)}</p>
    <p>Now scan participant QR codes.</p>
  `;

  $("matchPanel").hidden = false;
  $("tatamiLabel").textContent =
    `Tournament ID: ${data.tournamentId} · ${data.tatamiName}`;

  await loadCurrentMatch();
  setMessage("Paired. Select AKA or AO, then scan a participant.");
}

async function findParticipant(participantId) {
  // Existing participant QR codes contain participantId.
  const { collection, query, where, getDocs } =
    await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");

  const q = query(
    collection(db, "participants"),
    where("participantId", "==", participantId)
  );

  const snapshot = await getDocs(q);

  if (snapshot.empty) {
    throw new Error("Participant not found.");
  }

  if (snapshot.size > 1) {
    throw new Error("Duplicate participant IDs found. Contact the admin.");
  }

  const item = snapshot.docs[0];

  return {
    id: item.id,
    ...item.data()
  };
}

async function handleScan(decodedText) {
  if (scanBusy) return;

  scanBusy = true;

  try {
    const raw = decodedText.trim();

    // First scan must be a tatami pairing QR.
    if (!pairedDevice) {
      let payload;

      try {
        payload = JSON.parse(raw);
      } catch {
        throw new Error("Scan the pairing QR from Tournament Admin first.");
      }

      if (
        payload.type !== "AURATECH_TATAMI_PAIR" ||
        !payload.pairingId
      ) {
        throw new Error("This is not an AuraTech tatami pairing QR.");
      }

      await pairDevice(payload.pairingId);
      return;
    }

    // Do not allow a second pairing QR to silently change this device.
    if (raw.startsWith("{")) {
      throw new Error("This device is already paired. Unpair it first.");
    }

    const participant = await findParticipant(raw);

    if (!["Kumite", "Both"].includes(participant.eventType)) {
      throw new Error("This participant is not registered for Kumite.");
    }

    pendingParticipant = participant;

    $("participantPreview").innerHTML = `
      <h3>${escapeHTML(participant.name)}</h3>
      <p><strong>ID:</strong> ${escapeHTML(participant.participantId)}</p>
      <p><strong>Academy:</strong> ${escapeHTML(participant.academy)}</p>
      <p><strong>Coach:</strong> ${escapeHTML(participant.coach)}</p>
      <p><strong>Age:</strong> ${escapeHTML(participant.age)}</p>
      <p><strong>Weight:</strong> ${escapeHTML(participant.weight)} kg</p>
      <p><strong>Category:</strong> ${escapeHTML(participant.kumiteCategory)}</p>
      <p><strong>Assign to:</strong> ${selectedSide}</p>
    `;

    $("confirmParticipantBtn").disabled = false;
    setMessage("Participant found. Verify the details and confirm.");
  } catch (error) {
    console.error(error);
    setMessage(error.message);
  } finally {
    scanBusy = false;
  }
}

async function confirmParticipant() {
  if (!pendingParticipant || !pairedDevice) return;

  const button = $("confirmParticipantBtn");
  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const matchRef = doc(db, "tatamiMatches", pairedDevice.tatamiId);
    const participant = pendingParticipant;
    const side = selectedSide;

    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(matchRef);
      const current = snapshot.exists() ? snapshot.data() : {};

      if (
        current.tournamentId &&
        current.tournamentId !== pairedDevice.tournamentId
      ) {
        throw new Error("This tatami is assigned to another tournament.");
      }

      const aka = current.aka || null;
      const ao = current.ao || null;

      if (aka?.id === participant.id || ao?.id === participant.id) {
        throw new Error("This participant is already assigned to this match.");
      }

      if (side === "AKA" && aka) {
        throw new Error("AKA already has a participant. Clear the match first.");
      }

      if (side === "AO" && ao) {
        throw new Error("AO already has a participant. Clear the match first.");
      }

      transaction.set(matchRef, {
        tournamentId: pairedDevice.tournamentId,
        tatamiId: pairedDevice.tatamiId,
        tatamiName: pairedDevice.tatamiName,
        aka: side === "AKA" ? {
          id: participant.id,
          participantId: participant.participantId,
          name: participant.name,
          academy: participant.academy,
          coach: participant.coach,
          age: participant.age,
          weight: participant.weight,
          gender: participant.gender,
          kumiteCategory: participant.kumiteCategory
        } : aka,
        ao: side === "AO" ? {
          id: participant.id,
          participantId: participant.participantId,
          name: participant.name,
          academy: participant.academy,
          coach: participant.coach,
          age: participant.age,
          weight: participant.weight,
          gender: participant.gender,
          kumiteCategory: participant.kumiteCategory
        } : ao,
        updatedAt: serverTimestamp()
      }, { merge: true });
    });

    pendingParticipant = null;
    $("participantPreview").textContent = "Participant assigned successfully.";
    $("confirmParticipantBtn").textContent = "Confirm Competitor";

    await loadCurrentMatch();
    setMessage(`${participant.name} assigned to ${side}.`);
  } catch (error) {
    console.error(error);
    setMessage(`Could not assign participant: ${error.message}`);
  } finally {
    button.textContent = "Confirm Competitor";
    button.disabled = !pendingParticipant;
  }
}

async function clearMatch() {
  if (!pairedDevice) return;

  if (!confirm("Clear both AKA and AO assignments for this tatami?")) {
    return;
  }

  try {
    const ref = doc(db, "tatamiMatches", pairedDevice.tatamiId);

    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(ref);

      if (!snapshot.exists()) return;

      if (snapshot.data().tournamentId !== pairedDevice.tournamentId) {
        throw new Error("Tournament mismatch. Match was not cleared.");
      }

      transaction.update(ref, {
        aka: null,
        ao: null,
        updatedAt: serverTimestamp()
      });
    });

    pendingParticipant = null;
    $("participantPreview").textContent = "Match cleared.";
    $("confirmParticipantBtn").disabled = true;

    await loadCurrentMatch();
    setMessage("Current match cleared.");
  } catch (error) {
    setMessage(error.message);
  }
}

function unpairDevice() {
  if (!confirm("Unpair this device from its current tatami?")) return;

  localStorage.removeItem(STORAGE_KEY);
  location.reload();
}

async function startScanner() {
  scanner = new Html5Qrcode("reader");

  await scanner.start(
    { facingMode: "environment" },
    { fps: 10, qrbox: { width: 250, height: 250 } },
    handleScan
  );

  setMessage("Camera active. Scan the tatami pairing QR.");
}

async function initialize() {
  $("akaBtn").addEventListener("click", () => setSide("AKA"));
  $("aoBtn").addEventListener("click", () => setSide("AO"));
  $("confirmParticipantBtn").addEventListener("click", confirmParticipant);
  $("clearMatchBtn").addEventListener("click", clearMatch);
  $("unlockBtn").addEventListener("click", unpairDevice);

  const saved = localStorage.getItem(STORAGE_KEY);

  if (saved) {
    try {
      const pairing = JSON.parse(saved);
      await pairDevice(pairing.pairingId);
    } catch (error) {
      console.error("Saved pairing invalid:", error);
      localStorage.removeItem(STORAGE_KEY);
      pairedDevice = null;
    }
  }

  try {
    await startScanner();
  } catch (error) {
    console.error(error);
    setMessage("Camera unavailable. Allow camera access and use HTTPS.");
  }
}

initialize();
