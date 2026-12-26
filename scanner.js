
import { db } from "./firebase.js";

import {
  collection,
  query,
  where,
  getDocs,
  updateDoc,
  doc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const resultDiv = document.getElementById("result");
const statusDiv = document.getElementById("scannerStatus");

const html5QrCode = new Html5Qrcode("reader");

let scanLocked = false;
let pendingParticipant = null;
let pendingDocumentId = null;
let resumeTimer = null;

function setStatus(message) {
  statusDiv.textContent = message;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };

    return entities[character];
  });
}

function resumeScanner() {
  if (resumeTimer) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }

  if (!scanLocked) return;

  scanLocked = false;
  pendingParticipant = null;
  pendingDocumentId = null;

  try {
    html5QrCode.resume();
    setStatus("Scanner active. Ready for next participant.");
  } catch (error) {
    console.error("Scanner resume error:", error);
    setStatus("Scanner could not resume. Refresh the page.");
  }
}

function resumeAfterDelay(delay = 2000) {
  if (resumeTimer) clearTimeout(resumeTimer);

  resumeTimer = setTimeout(() => {
    resumeScanner();
  }, delay);
}

function showMessage(title, message) {
  resultDiv.innerHTML = `
    <h2>${escapeHTML(title)}</h2>
    <p>${escapeHTML(message)}</p>
  `;
}

function showParticipantConfirmation(participant, documentId) {
  pendingParticipant = participant;
  pendingDocumentId = documentId;

  resultDiv.innerHTML = `
    <h2>🔍 Verify Participant</h2>

    <div class="participant-details">
      <p><strong>Name:</strong> ${escapeHTML(participant.name)}</p>
      <p><strong>Participant ID:</strong> ${escapeHTML(participant.participantId)}</p>
      <p><strong>Age:</strong> ${escapeHTML(participant.age)}</p>
      <p><strong>Gender:</strong> ${escapeHTML(participant.gender)}</p>
      <p><strong>Weight:</strong> ${escapeHTML(participant.weight)} kg</p>
      <p><strong>Academy:</strong> ${escapeHTML(participant.academy)}</p>
      <p><strong>Coach:</strong> ${escapeHTML(participant.coach)}</p>
      <p><strong>Event:</strong> ${escapeHTML(participant.eventType)}</p>
    </div>

    <p>Confirm that this is the correct participant.</p>

    <div class="scanner-actions">
      <button type="button" class="confirm-btn" id="confirmPresentBtn">
        ✅ Confirm Present
      </button>

      <button type="button" class="cancel-btn" id="cancelScanBtn">
        Cancel
      </button>
    </div>
  `;

  document
    .getElementById("confirmPresentBtn")
    .addEventListener("click", confirmCheckIn);

  document
    .getElementById("cancelScanBtn")
    .addEventListener("click", cancelCheckIn);

  setStatus("Scan paused. Waiting for check-in confirmation.");
}

async function onScanSuccess(decodedText) {
  if (scanLocked) return;

  scanLocked = true;
  html5QrCode.pause();

  try {
    const participantId = decodedText.trim();

    const participantsRef = collection(db, "participants");

    const participantQuery = query(
      participantsRef,
      where("participantId", "==", participantId)
    );

    const snapshot = await getDocs(participantQuery);

    if (snapshot.empty) {
      showMessage("❌ Participant Not Found", participantId);
      resumeAfterDelay();
      return;
    }

    const participantDoc = snapshot.docs[0];
    const participant = participantDoc.data();

    if (participant.checkedIn === true) {
      resultDiv.innerHTML = `
        <h2>⚠️ Already Checked In</h2>
        <div class="participant-details">
          <p><strong>Name:</strong> ${escapeHTML(participant.name)}</p>
          <p><strong>Participant ID:</strong> ${escapeHTML(participant.participantId)}</p>
          <p><strong>Status:</strong> Present</p>
        </div>
      `;

      resumeAfterDelay();
      return;
    }

    showParticipantConfirmation(participant, participantDoc.id);

  } catch (error) {
    console.error("QR scan error:", error);

    showMessage(
      "❌ Scan Error",
      "Could not retrieve participant details. Please try again."
    );

    resumeAfterDelay(3000);
  }
}

async function confirmCheckIn() {
  if (!pendingParticipant || !pendingDocumentId) return;

  const confirmButton = document.getElementById("confirmPresentBtn");
  const cancelButton = document.getElementById("cancelScanBtn");

  confirmButton.disabled = true;
  cancelButton.disabled = true;
  confirmButton.textContent = "Saving...";

  try {
    await updateDoc(
      doc(db, "participants", pendingDocumentId),
      {
        checkedIn: true,
        checkInTime: new Date()
      }
    );

    const participant = pendingParticipant;

    resultDiv.innerHTML = `
      <h2>✅ CHECKED IN</h2>

      <div class="participant-details">
        <p><strong>Name:</strong> ${escapeHTML(participant.name)}</p>
        <p><strong>Participant ID:</strong> ${escapeHTML(participant.participantId)}</p>
        <p><strong>Event:</strong> ${escapeHTML(participant.eventType)}</p>
        <p><strong>Status:</strong> Present</p>
      </div>
    `;

    setStatus("Check-in successful.");

    pendingParticipant = null;
    pendingDocumentId = null;

    resumeAfterDelay(2500);

  } catch (error) {
    console.error("Check-in update error:", error);

    showMessage(
      "❌ Check-in Failed",
      "The participant could not be marked present. Please try again."
    );

    resumeAfterDelay(3000);
  }
}

function cancelCheckIn() {
  resultDiv.innerHTML = `
    <h2>↩️ Check-in Cancelled</h2>
    <p>No changes were made to the participant record.</p>
  `;

  resumeAfterDelay(1000);
}

html5QrCode.start(
  { facingMode: "environment" },
  {
    fps: 10,
    qrbox: 250
  },
  onScanSuccess
).then(() => {
  setStatus("Scanner active. Ready to scan.");
}).catch(error => {
  console.error("Camera start error:", error);

  showMessage(
    "📷 Camera Unavailable",
    "Allow camera access and reload this page. Use HTTPS when accessing the scanner."
  );

  setStatus("Camera could not start.");
});
