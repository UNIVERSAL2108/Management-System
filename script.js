
import { db } from "./firebase.js";

import {
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  setDoc,
  runTransaction,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// =====================================
// DOM HELPER
// =====================================

const $ = id => document.getElementById(id);

// =====================================
// DEFAULT SETTINGS
// =====================================

let settings = {
  championshipName: "SMA Championship",
  cardSubtitle: "Official Participant Pass",
  idPrefix: "SMA",
  startingNumber: 1
};

// =====================================
// DIVISION ENGINE
// =====================================

function getDivision(age) {
  if (age <= 5) return "Under 6";
  if (age <= 7) return "6-7 Years";
  if (age <= 9) return "8-9 Years";
  if (age <= 11) return "10-11 Years";
  if (age <= 13) return "Sub-Junior";
  if (age <= 15) return "Cadet";
  if (age <= 17) return "Junior";
  if (age <= 20) return "Under 21";

  return "Senior";
}

// =====================================
// KUMITE CATEGORY ENGINE
// =====================================

function getKumiteCategory(age, gender, weight) {
  const tolerance = 0.2;

  function findCategory(categories) {
    for (const limit of categories) {
      if (weight <= limit + tolerance) {
        return `-${limit}kg`;
      }
    }

    return `+${categories[categories.length - 1]}kg`;
  }

  if (age <= 5) return findCategory([15, 20]);
  if (age <= 7) return findCategory([20, 25]);
  if (age <= 9) return findCategory([25, 30, 35]);
  if (age <= 11) return findCategory([30, 35, 40, 45]);

  if (age <= 13) {
    return findCategory(
      gender === "Male"
        ? [40, 45, 50, 55, 60, 65]
        : [35, 40, 45, 50, 55, 60]
    );
  }

  if (age <= 15) {
    return findCategory(
      gender === "Male"
        ? [52, 57, 63, 70]
        : [47, 54, 61]
    );
  }

  if (age <= 17) {
    return findCategory(
      gender === "Male"
        ? [55, 61, 68, 76]
        : [48, 53, 59, 66]
    );
  }

  return findCategory(
    gender === "Male"
      ? [55, 60, 67, 75, 84]
      : [50, 55, 61, 68]
  );
}

// =====================================
// PARTICIPANT ID HELPERS
// =====================================

function cleanPrefix(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function generateId(prefix, number) {
  return `${prefix}-${String(number).padStart(3, "0")}`;
}

function updatePreview() {
  const prefix = cleanPrefix($("idPrefix").value) || "SMA";

  const number = Math.max(
    1,
    Number($("startingNumber").value) || 1
  );

  $("idPreview").textContent =
    `Preview: ${generateId(prefix, number)}`;
}

// =====================================
// LOAD CHAMPIONSHIP SETTINGS
// =====================================

async function loadSettings() {
  const settingsRef = doc(db, "appSettings", "championship");

  const snapshot = await getDoc(settingsRef);

  if (snapshot.exists()) {
    settings = {
      ...settings,
      ...snapshot.data()
    };
  }

  $("championshipName").value = settings.championshipName;
  $("cardSubtitle").value = settings.cardSubtitle;
  $("idPrefix").value = settings.idPrefix;
  $("startingNumber").value = settings.startingNumber;

  updatePreview();
}

// =====================================
// SAVE CHAMPIONSHIP SETTINGS
// =====================================

$("idPrefix").addEventListener("input", updatePreview);
$("startingNumber").addEventListener("input", updatePreview);

$("saveSettingsBtn").addEventListener("click", async () => {
  const championshipName =
    $("championshipName").value.trim();

  const cardSubtitle =
    $("cardSubtitle").value.trim() ||
    "Official Participant Pass";

  const idPrefix = cleanPrefix($("idPrefix").value);

  const startingNumber =
    Number($("startingNumber").value);

  if (
    !championshipName ||
    !idPrefix ||
    !Number.isInteger(startingNumber) ||
    startingNumber < 1
  ) {
    $("settingsMessage").textContent =
      "Enter a valid championship name, prefix and starting number.";

    return;
  }

  try {
    const updatedSettings = {
      championshipName,
      cardSubtitle,
      idPrefix,
      startingNumber,
      updatedAt: new Date()
    };

    await setDoc(
      doc(db, "appSettings", "championship"),
      updatedSettings,
      { merge: true }
    );

    settings = {
      ...settings,
      ...updatedSettings
    };

    $("settingsMessage").textContent =
      "Settings saved successfully. Existing IDs remain unchanged.";

    updatePreview();

  } catch (error) {
    console.error("Settings save error:", error);

    $("settingsMessage").textContent =
      `Settings save failed: ${error.message}`;
  }
});

// =====================================
// GENERATE SEQUENTIAL PARTICIPANT ID
// =====================================

async function generateParticipantId(prefix, startingNumber) {

  const participantsSnapshot = await getDocs(
    collection(db, "participants")
  );

  let highestExisting = 0;

  participantsSnapshot.forEach(participantDoc => {
    const existingId = String(
      participantDoc.data().participantId || ""
    );

    const match = existingId.match(
      new RegExp(`^${prefix}-(\\d+)$`, "i")
    );

    if (match) {
      highestExisting = Math.max(
        highestExisting,
        Number(match[1])
      );
    }
  });

  const counterRef = doc(
    db,
    "counters",
    `participantIds_${prefix}`
  );

  const nextNumber = await runTransaction(
    db,
    async transaction => {

      const counterSnapshot =
        await transaction.get(counterRef);

      const previousNumber = counterSnapshot.exists()
        ? Number(counterSnapshot.data().lastNumber || 0)
        : 0;

      const next = Math.max(
        highestExisting + 1,
        previousNumber + 1,
        startingNumber
      );

      transaction.set(
        counterRef,
        {
          prefix,
          lastNumber: next,
          updatedAt: new Date()
        },
        { merge: true }
      );

      return next;
    }
  );

  return generateId(prefix, nextNumber);
}

// =====================================
// ADD PARTICIPANT
// =====================================

$("addBtn").addEventListener("click", async () => {

  const name = $("name").value.trim();
  const age = Number($("age").value);
  const weight = Number($("weight").value);

  const coach = $("coach").value.trim();
  const academy = $("academy").value.trim();

  const gender = $("gender").value;
  const eventType = $("eventType").value;

  if (
    !name ||
    !Number.isInteger(age) ||
    age < 1 ||
    !Number.isFinite(weight) ||
    weight <= 0 ||
    !coach ||
    !academy ||
    !gender ||
    !eventType
  ) {
    $("registrationMessage").textContent =
      "Please fill all fields correctly.";

    return;
  }

  const button = $("addBtn");

  button.disabled = true;
  button.textContent = "Saving...";

  try {

    // Fetch latest saved settings
    const settingsSnapshot = await getDoc(
      doc(db, "appSettings", "championship")
    );

    const currentSettings = settingsSnapshot.exists()
      ? { ...settings, ...settingsSnapshot.data() }
      : settings;

    const prefix = cleanPrefix(currentSettings.idPrefix);

    if (!prefix) {
      throw new Error("Invalid participant ID prefix.");
    }

    // Generate participant ID
    const participantId = await generateParticipantId(
      prefix,
      Number(currentSettings.startingNumber) || 1
    );

    // Calculate categories
    const division = getDivision(age);

    const kumiteCategory = getKumiteCategory(
      age,
      gender,
      weight
    );

    const kataCategory = `${division} ${gender} Kata`;

    // Save participant
    await addDoc(
      collection(db, "participants"),
      {
        participantId,
        name,
        age,
        weight,
        coach,
        academy,
        gender,
        eventType,

        division,
        kumiteCategory,
        kataCategory,

        checkedIn: false,
        checkInTime: null,

        createdAt: new Date()
      }
    );

    $("registrationMessage").textContent =
      `Participant registered successfully! ID: ${participantId}`;

    [
      "name",
      "age",
      "weight",
      "coach",
      "academy",
      "gender",
      "eventType"
    ].forEach(id => {
      $(id).value = "";
    });

  } catch (error) {

    console.error("Registration error:", error);

    $("registrationMessage").textContent =
      `Registration failed: ${error.message}`;

  } finally {

    button.disabled = false;
    button.textContent = "Add Participant";
  }
});

// =====================================
// DELETE ALL PARTICIPANT DATA
// =====================================

const deleteButton = $("deleteAllParticipantsBtn");

if (deleteButton) {

  deleteButton.addEventListener("click", async () => {

    const message = $("deleteDataMessage");

    const confirmation = prompt(
      "WARNING: This will permanently delete ALL participant records.\n\n" +
      "Championship settings will remain unchanged.\n\n" +
      "Type DELETE ALL PARTICIPANTS to continue:"
    );

    if (confirmation !== "DELETE ALL PARTICIPANTS") {
      message.textContent =
        "Deletion cancelled. No data was changed.";
      return;
    }

    const finalConfirmation = confirm(
      "FINAL WARNING:\n\n" +
      "Are you absolutely sure you want to delete every participant record?"
    );

    if (!finalConfirmation) {
      message.textContent = "Deletion cancelled.";
      return;
    }

    deleteButton.disabled = true;
    deleteButton.textContent = "Deleting...";

    message.textContent = "Reading participant records...";

    try {

      const participantsSnapshot = await getDocs(
        collection(db, "participants")
      );

      const countersSnapshot = await getDocs(
        collection(db, "counters")
      );

      const documentsToDelete = [
        ...participantsSnapshot.docs.map(item => item.ref),

        ...countersSnapshot.docs
          .filter(item =>
            item.id.startsWith("participantIds_")
          )
          .map(item => item.ref)
      ];

      let deletedCount = 0;

      // Batch deletion: maximum 400 operations per batch.

      for (
        let i = 0;
        i < documentsToDelete.length;
        i += 400
      ) {

        const batch = writeBatch(db);

        const chunk = documentsToDelete.slice(
          i,
          i + 400
        );

        chunk.forEach(reference => {
          batch.delete(reference);
        });

        await batch.commit();

        deletedCount += chunk.length;

        message.textContent =
          `Deleting data... ${deletedCount}/${documentsToDelete.length} records processed.`;
      }

      message.textContent =
        `Successfully deleted ${participantsSnapshot.size} participants and reset their ID counters.`;

      alert(
        "Participant data has been deleted successfully.\n\n" +
        "Championship settings have been preserved."
      );

    } catch (error) {

      console.error("Participant deletion error:", error);

      message.textContent =
        `Deletion failed: ${error.message}. Check Firestore permissions.`;

    } finally {

      deleteButton.disabled = false;
      deleteButton.textContent =
        "Delete All Participant Data";
    }
  });

} else {
  console.warn(
    "Delete button not found in admin.html."
  );
}

// =====================================
// INITIALIZE APPLICATION
// =====================================

loadSettings().catch(error => {

  console.error("Settings loading error:", error);

  $("settingsMessage").textContent =
    `Could not load settings: ${error.message}`;
});
