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

let importRows = [];

// =====================================
// CATEGORY ENGINE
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
// ID HELPERS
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
// SETTINGS
// =====================================

async function loadSettings() {
  const snapshot = await getDoc(
    doc(db, "appSettings", "championship")
  );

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

$("idPrefix").addEventListener("input", updatePreview);
$("startingNumber").addEventListener("input", updatePreview);

$("saveSettingsBtn").addEventListener("click", async () => {
  const championshipName = $("championshipName").value.trim();

  const cardSubtitle =
    $("cardSubtitle").value.trim() || "Official Participant Pass";

  const idPrefix = cleanPrefix($("idPrefix").value);
  const startingNumber = Number($("startingNumber").value);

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

    settings = { ...settings, ...updatedSettings };

    $("settingsMessage").textContent =
      "Settings saved successfully. Existing IDs remain unchanged.";

    updatePreview();

  } catch (error) {
    console.error(error);

    $("settingsMessage").textContent =
      `Settings save failed: ${error.message}`;
  }
});

// =====================================
// RESERVE PARTICIPANT IDS
// =====================================

async function reserveParticipantIds(count, prefix, startingNumber) {
  const participantsSnapshot = await getDocs(
    collection(db, "participants")
  );

  let highestExisting = 0;

  participantsSnapshot.forEach(item => {
    const id = String(item.data().participantId || "");

    const match = id.match(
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

  const firstNumber = await runTransaction(
    db,
    async transaction => {
      const snapshot = await transaction.get(counterRef);

      const previousNumber = snapshot.exists()
        ? Number(snapshot.data().lastNumber || 0)
        : 0;

      const first = Math.max(
        highestExisting + 1,
        previousNumber + 1,
        startingNumber
      );

      transaction.set(
        counterRef,
        {
          prefix,
          lastNumber: first + count - 1,
          updatedAt: new Date()
        },
        { merge: true }
      );

      return first;
    }
  );

  return Array.from(
    { length: count },
    (_, index) => generateId(prefix, firstNumber + index)
  );
}

// =====================================
// NORMALIZE INPUT VALUES
// =====================================

function normalizeGender(value) {
  const gender = String(value || "").trim().toLowerCase();

  if (gender === "male" || gender === "m") return "Male";
  if (gender === "female" || gender === "f") return "Female";

  return "";
}

function normalizeEventType(value) {
  const event = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");

  if (event === "kata") return "Kata";
  if (event === "kumite") return "Kumite";
  if (event === "both") return "Both";

  return "";
}

// =====================================
// MANUAL REGISTRATION
// =====================================

$("addBtn").addEventListener("click", async () => {
  const name = $("name").value.trim();
  const age = Number($("age").value);
  const weight = Number($("weight").value);
  const coach = $("coach").value.trim();
  const academy = $("academy").value.trim();
  const gender = normalizeGender($("gender").value);
  const eventType = normalizeEventType($("eventType").value);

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
    // Check existing registrations before reserving an ID or saving.
    const participantsSnapshot = await getDocs(
      collection(db, "participants")
    );

    const existingParticipants = participantsSnapshot.docs.map(item => ({
      firestoreId: item.id,
      ...item.data()
    }));

    const newParticipant = {
      name,
      age,
      weight,
      coach,
      academy,
      gender,
      eventType
    };

    const exactMatch = existingParticipants.find(existing =>
      participantSignature(existing) === participantSignature(newParticipant)
    );

    const likelyMatch = exactMatch || existingParticipants.find(existing =>
      participantIdentityKey(existing) === participantIdentityKey(newParticipant)
    );

    if (likelyMatch) {
      const matchType = exactMatch
        ? "Exact duplicate"
        : "Possible duplicate";

      const details =
        `Name: ${likelyMatch.name || "N/A"}\n` +
        `Age: ${likelyMatch.age ?? "N/A"}\n` +
        `Gender: ${likelyMatch.gender || "N/A"}\n` +
        `Academy: ${likelyMatch.academy || "N/A"}\n` +
        `Coach: ${likelyMatch.coach || "N/A"}\n` +
        `Participant ID: ${likelyMatch.participantId || "N/A"}`;

      const addAnyway = confirm(
        `${matchType} participant found.\n\n` +
        `${details}\n\n` +
        "Do you still want to register this participant?"
      );

      if (!addAnyway) {
        $("registrationMessage").textContent =
          "Registration cancelled. Existing matching participant was not changed.";
        return;
      }
    }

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

    const [participantId] = await reserveParticipantIds(
      1,
      prefix,
      Number(currentSettings.startingNumber) || 1
    );

    await addDoc(collection(db, "participants"), {
      participantId,
      name,
      age,
      weight,
      coach,
      academy,
      gender,
      eventType,
      division: getDivision(age),
      kumiteCategory: getKumiteCategory(age, gender, weight),
      kataCategory: `${getDivision(age)} ${gender} Kata`,
      checkedIn: false,
      checkInTime: null,
      createdAt: new Date()
    });

    $("registrationMessage").textContent =
      `Participant registered successfully! ID: ${participantId}`;

    [
      "name", "age", "weight", "coach",
      "academy", "gender", "eventType"
    ].forEach(id => {
      $(id).value = "";
    });

  } catch (error) {
    console.error(error);

    $("registrationMessage").textContent =
      `Registration failed: ${error.message}`;

  } finally {
    button.disabled = false;
    button.textContent = "Add Participant";
  }
});

// =====================================
// BULK IMPORT HELPERS
// =====================================

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getField(row, aliases) {
  const keys = Object.keys(row);

  for (const alias of aliases) {
    const match = keys.find(
      key => normalizeHeader(key) === normalizeHeader(alias)
    );

    if (match !== undefined) return row[match];
  }

  return "";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function participantSignature(person) {
  return [
    person.name,
    person.age,
    person.weight,
    person.coach,
    person.academy,
    person.gender,
    person.eventType
  ].map(value => String(value ?? "").trim().toLowerCase()).join("|");
}

// Normalized identity match for likely duplicate registrations.
function normalizeDuplicateValue(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function participantIdentityKey(person) {
  return [
    normalizeDuplicateValue(person.name),
    Number(person.age),
    normalizeDuplicateValue(person.gender),
    normalizeDuplicateValue(person.academy)
  ].join("|");
}

function isEmptyRow(row) {
  return Object.values(row).every(
    value => String(value ?? "").trim() === ""
  );
}

// =====================================
// VALIDATE IMPORT ROWS
// =====================================

function validateImportRows(rawRows) {
  const seenSignatures = new Set();
  const seenIdentityKeys = new Set();

  return rawRows
    .filter(row => !isEmptyRow(row))
    .map((row, index) => {
      const person = {
        name: String(
          getField(row, ["Name", "Player Name"])
        ).trim(),

        age: Number(getField(row, ["Age"])),

        weight: Number(
          getField(row, ["Weight", "Weight (kg)", "Weight Kg"])
        ),

        coach: String(
          getField(row, ["Coach", "Coach Name"])
        ).trim(),

        academy: String(
          getField(row, ["Academy", "Academy Name"])
        ).trim(),

        gender: normalizeGender(
          getField(row, ["Gender"])
        ),

        eventType: normalizeEventType(
          getField(row, ["Event Type", "Event", "Events"])
        )
      };

      const errors = [];

      if (!person.name) errors.push("Missing name");

      if (!Number.isInteger(person.age) || person.age < 1) {
        errors.push("Invalid age");
      }

      if (!Number.isFinite(person.weight) || person.weight <= 0) {
        errors.push("Invalid weight");
      }

      if (!person.coach) errors.push("Missing coach");
      if (!person.academy) errors.push("Missing academy");

      if (!person.gender) {
        errors.push("Gender must be Male or Female");
      }

      if (!person.eventType) {
        errors.push("Event Type must be Kata, Kumite or Both");
      }

      if (!errors.length) {
        const signature = participantSignature(person);
        const identityKey = participantIdentityKey(person);

        if (seenSignatures.has(signature)) {
          errors.push("Exact duplicate row in uploaded file");
        } else if (seenIdentityKeys.has(identityKey)) {
          errors.push(
            "Possible duplicate row: same name, age, gender and academy"
          );
        }

        if (!errors.length) {
          seenSignatures.add(signature);
          seenIdentityKeys.add(identityKey);
        }
      }

      return {
        ...person,
        errors,
        valid: errors.length === 0
      };
    });
}

// =====================================
// PREVIEW FILE
// =====================================

$("previewImportBtn").addEventListener("click", async () => {
  const file = $("participantFile").files[0];

  $("importMessage").textContent = "";
  $("importPreview").hidden = true;
  $("importParticipantsBtn").disabled = true;
  importRows = [];

  if (!file) {
    $("importMessage").textContent =
      "Please choose an Excel or CSV file first.";
    return;
  }

  if (!window.XLSX) {
    $("importMessage").textContent =
      "Excel reader failed to load. Refresh the page and try again.";
    return;
  }

  const extension = file.name.split(".").pop().toLowerCase();

  if (!["xlsx", "xls", "csv"].includes(extension)) {
    $("importMessage").textContent =
      "Unsupported file. Please upload XLSX, XLS or CSV.";
    return;
  }

  $("previewImportBtn").disabled = true;
  $("previewImportBtn").textContent = "Reading file...";

  try {
    const data = await file.arrayBuffer();

    const workbook = window.XLSX.read(data, {
      type: "array",
      cellDates: false
    });

    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];

    const rawRows = window.XLSX.utils.sheet_to_json(firstSheet, {
      defval: "",
      raw: false
    });

    if (!rawRows.length) {
      throw new Error("The selected file contains no participant rows.");
    }

    importRows = validateImportRows(rawRows);

    const validCount = importRows.filter(row => row.valid).length;
    const invalidCount = importRows.length - validCount;

    $("importSummary").textContent =
      `Total rows: ${importRows.length} | Valid: ${validCount} | Invalid: ${invalidCount}`;

    $("importPreviewBody").innerHTML = importRows
      .slice(0, 30)
      .map(row => `
        <tr>
          <td style="padding:8px;">${escapeHTML(row.name)}</td>
          <td style="padding:8px;">${escapeHTML(row.age)}</td>
          <td style="padding:8px;">${escapeHTML(row.weight)}</td>
          <td style="padding:8px;">${escapeHTML(row.coach)}</td>
          <td style="padding:8px;">${escapeHTML(row.academy)}</td>
          <td style="padding:8px;">${escapeHTML(row.gender)}</td>
          <td style="padding:8px;">${escapeHTML(row.eventType)}</td>
          <td style="padding:8px; color:${row.valid ? "green" : "red"};">
            ${row.valid ? "Valid" : escapeHTML(row.errors.join(", "))}
          </td>
        </tr>
      `).join("");

    $("importWarning").textContent =
      importRows.length > 30
        ? `Showing first 30 rows. ${importRows.length - 30} additional rows are included in the import check.`
        : "Review the rows before importing.";

    $("importPreview").hidden = false;
    $("importParticipantsBtn").disabled = validCount === 0;

    $("importMessage").textContent =
      "File read successfully. Review the preview below.";

  } catch (error) {
    console.error("File preview error:", error);

    $("importMessage").textContent =
      `Could not read file: ${error.message}`;

  } finally {
    $("previewImportBtn").disabled = false;
    $("previewImportBtn").textContent = "Preview File";
  }
});

// Clear old preview when another file is selected
$("participantFile").addEventListener("change", () => {
  importRows = [];

  $("importPreview").hidden = true;
  $("importParticipantsBtn").disabled = true;
  $("importSummary").textContent = "";
  $("importWarning").textContent = "";
  $("importProgress").textContent = "";
  $("importMessage").textContent =
    "New file selected. Click Preview File.";
});

// =====================================
// IMPORT PARTICIPANTS
// =====================================

$("importParticipantsBtn").addEventListener("click", async () => {
  const button = $("importParticipantsBtn");

  const validRows = importRows.filter(row => row.valid);

  if (!validRows.length) {
    $("importProgress").textContent =
      "No valid participants to import.";
    return;
  }

  const confirmed = confirm(
    `You are about to import ${validRows.length} participants.\n\n` +
    "Existing matching participants will be skipped.\n\n" +
    "Continue?"
  );

  if (!confirmed) return;

  button.disabled = true;
  button.textContent = "Importing...";

  $("cancelImportBtn").disabled = true;
  $("previewImportBtn").disabled = true;

  try {
    $("importProgress").textContent =
      "Checking existing participants...";

    const existingSnapshot = await getDocs(
      collection(db, "participants")
    );

    const existingSignatures = new Set();
    const existingIdentityKeys = new Set();

    existingSnapshot.forEach(item => {
      const person = item.data();

      existingSignatures.add(participantSignature(person));
      existingIdentityKeys.add(participantIdentityKey(person));
    });

    const newRows = [];

    let exactDuplicateCount = 0;
    let likelyDuplicateCount = 0;

    for (const row of validRows) {
      const signature = participantSignature(row);
      const identityKey = participantIdentityKey(row);

      if (existingSignatures.has(signature)) {
        exactDuplicateCount++;
        continue;
      }

      if (existingIdentityKeys.has(identityKey)) {
        likelyDuplicateCount++;
        continue;
      }

      newRows.push(row);

      // Prevent another matching row later in this upload.
      existingSignatures.add(signature);
      existingIdentityKeys.add(identityKey);
    }

    const skippedCount =
      exactDuplicateCount + likelyDuplicateCount;

    if (!newRows.length) {
      $("importProgress").textContent =
        `Nothing new to import. ${skippedCount} matching records were skipped.`;
      return;
    }

    const settingsSnapshot = await getDoc(
      doc(db, "appSettings", "championship")
    );

    const currentSettings = settingsSnapshot.exists()
      ? { ...settings, ...settingsSnapshot.data() }
      : settings;

    const prefix = cleanPrefix(currentSettings.idPrefix);

    if (!prefix) {
      throw new Error("Invalid participant ID prefix in settings.");
    }

    $("importProgress").textContent =
      `Reserving ${newRows.length} participant IDs...`;

    const participantIds = await reserveParticipantIds(
      newRows.length,
      prefix,
      Number(currentSettings.startingNumber) || 1
    );

    let importedCount = 0;

    for (let i = 0; i < newRows.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = newRows.slice(i, i + 400);

      chunk.forEach((person, chunkIndex) => {
        const participantId = participantIds[i + chunkIndex];

        const participantRef = doc(
          collection(db, "participants")
        );

        batch.set(participantRef, {
          participantId,
          name: person.name,
          age: person.age,
          weight: person.weight,
          coach: person.coach,
          academy: person.academy,
          gender: person.gender,
          eventType: person.eventType,

          division: getDivision(person.age),

          kumiteCategory: getKumiteCategory(
            person.age,
            person.gender,
            person.weight
          ),

          kataCategory:
            `${getDivision(person.age)} ${person.gender} Kata`,

          checkedIn: false,
          checkInTime: null,
          createdAt: new Date()
        });
      });

      await batch.commit();

      importedCount += chunk.length;

      $("importProgress").textContent =
        `Imported ${importedCount} of ${newRows.length} participants...`;
    }

    $("importProgress").textContent =
      `SUCCESS: ${importedCount} participants imported.\n` +
      `Exact duplicates skipped: ${exactDuplicateCount}\n` +
      `Likely duplicates skipped: ${likelyDuplicateCount}\n` +
      `Invalid rows excluded: ${importRows.length - validRows.length}`;

    $("importMessage").textContent =
      "Bulk import completed successfully.";

    alert(
      `Import completed!\n\n` +
      `Imported: ${importedCount}\n` +
      `Exact duplicates skipped: ${exactDuplicateCount}\n` +
      `Likely duplicates skipped: ${likelyDuplicateCount}\n` +
      `Invalid rows: ${importRows.length - validRows.length}`
    );

    importRows = [];
    $("participantFile").value = "";
    $("importPreview").hidden = true;

  } catch (error) {
    console.error("Bulk import error:", error);

    $("importProgress").textContent =
      `Import failed: ${error.message}. Check Firestore permissions and imported records before retrying.`;

  } finally {
    button.disabled = false;
    button.textContent = "Import Valid Participants";

    $("cancelImportBtn").disabled = false;
    $("previewImportBtn").disabled = false;
  }
});

// =====================================
// CANCEL IMPORT
// =====================================

$("cancelImportBtn").addEventListener("click", () => {
  importRows = [];

  $("participantFile").value = "";
  $("importPreview").hidden = true;
  $("importParticipantsBtn").disabled = true;
  $("importProgress").textContent = "";
  $("importMessage").textContent = "Import cancelled.";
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
      message.textContent = "Deletion cancelled.";
      return;
    }

    if (!confirm("FINAL WARNING: Delete every participant record?")) {
      message.textContent = "Deletion cancelled.";
      return;
    }

    deleteButton.disabled = true;
    deleteButton.textContent = "Deleting...";

    try {
      const participantsSnapshot = await getDocs(
        collection(db, "participants")
      );

      const countersSnapshot = await getDocs(
        collection(db, "counters")
      );

      const references = [
        ...participantsSnapshot.docs.map(item => item.ref),

        ...countersSnapshot.docs
          .filter(item => item.id.startsWith("participantIds_"))
          .map(item => item.ref)
      ];

      let deletedCount = 0;

      for (let i = 0; i < references.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = references.slice(i, i + 400);

        chunk.forEach(reference => batch.delete(reference));

        await batch.commit();
        deletedCount += chunk.length;

        message.textContent =
          `Deleting... ${deletedCount}/${references.length}`;
      }

      message.textContent =
        `Deleted ${participantsSnapshot.size} participants. ID counters reset.`;

      alert("Participant data deleted successfully.");

    } catch (error) {
      console.error(error);

      message.textContent =
        `Deletion failed: ${error.message}`;

    } finally {
      deleteButton.disabled = false;
      deleteButton.textContent = "Delete All Participant Data";
    }
  });
}

// =====================================
// MARK ALL PARTICIPANTS PRESENT
// =====================================

const markAllPresentButton = $("markAllPresentBtn");

if (markAllPresentButton) {
  markAllPresentButton.addEventListener("click", async () => {
    const message = $("markAllPresentMessage");

    const confirmation = confirm(
      "Are you sure you want to mark ALL registered participants as present?\n\n" +
      "Participants already marked present will keep their original check-in time."
    );

    if (!confirmation) {
      message.textContent = "Action cancelled.";
      return;
    }

    markAllPresentButton.disabled = true;
    markAllPresentButton.textContent = "Updating...";

    try {
      const snapshot = await getDocs(
        collection(db, "participants")
      );

      if (snapshot.empty) {
        message.textContent = "No participants found.";
        return;
      }

      // Only update participants who are not already checked in.
      const absentParticipants = snapshot.docs.filter(
        participant => participant.data().checkedIn !== true
      );

      if (!absentParticipants.length) {
        message.textContent =
          "All participants are already marked present.";
        return;
      }

      let updatedCount = 0;

      for (let i = 0; i < absentParticipants.length; i += 400) {
        const batch = writeBatch(db);

        const chunk = absentParticipants.slice(i, i + 400);
        const checkInTime = new Date();

        chunk.forEach(participant => {
          batch.update(participant.ref, {
            checkedIn: true,
            checkInTime
          });
        });

        await batch.commit();

        updatedCount += chunk.length;

        message.textContent =
          `Updating attendance: ${updatedCount}/${absentParticipants.length}`;
      }

      message.textContent =
        `Successfully marked ${updatedCount} additional participants present.`;

    } catch (error) {
      console.error("Mark all present error:", error);

      message.textContent =
        `Update failed: ${error.message}`;

    } finally {
      markAllPresentButton.disabled = false;
      markAllPresentButton.textContent = "Mark All Present";
    }
  });
}

// =====================================
// INITIALIZE
// =====================================

loadSettings().catch(error => {
  console.error("Settings loading error:", error);

  $("settingsMessage").textContent =
    `Could not load settings: ${error.message}`;
});
