
import { db } from "./firebase.js";

import {
  collection,
  getDocs,
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);

const cardsGrid = $("cardsGrid");
const cardSearch = $("cardSearch");
const coachFilter = $("coachFilter");
const resultCount = $("resultCount");

const printAllBtn = $("printAllBtn");
const printCoachBtn = $("printCoachBtn");

const absentCoachFilter = $("absentCoachFilter");
const absentCount = $("absentCount");
const absentPreviewBody = $("absentPreviewBody");
const absentPrintBody = $("absentPrintBody");

let allParticipants = [];
let championshipSettings = {
  championshipName: "SMA Championship",
  cardSubtitle: "Official Participant Pass"
};

let currentPrintMode = null;

const valueText = value =>
  String(value ?? "").trim() || "-";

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

function categoryFor(participant) {
  if (participant.eventType === "Kata") {
    return participant.kataCategory || participant.division || "-";
  }

  if (participant.eventType === "Kumite") {
    return participant.kumiteCategory || "-";
  }

  if (participant.eventType === "Both") {
    return `Kata: ${valueText(participant.kataCategory)} | Kumite: ${valueText(participant.kumiteCategory)}`;
  }

  return "-";
}

function makeField(label, value, className = "") {
  return `
    <div class="id-field ${className}">
      <span class="id-field-label">${escapeHTML(label)}</span>
      <strong>${escapeHTML(valueText(value))}</strong>
    </div>
  `;
}

function createCard(participant) {
  const card = document.createElement("article");
  card.className = "participant-id-card";

  const header = document.createElement("header");
  header.className = "id-card-header";

  const brand = document.createElement("div");
  brand.className = "id-card-brand";
  brand.textContent = championshipSettings.championshipName;

  const subtitle = document.createElement("span");
  subtitle.className = "id-card-subtitle";
  subtitle.textContent = championshipSettings.cardSubtitle;

  header.append(brand, subtitle);

  const body = document.createElement("div");
  body.className = "id-card-body";

  const details = document.createElement("div");
  details.className = "id-card-details";

  const name = document.createElement("h2");
  name.className = "id-player-name";
  name.textContent = valueText(participant.name);

  details.append(name);

  details.insertAdjacentHTML(
    "beforeend",
    makeField("PARTICIPANT ID", participant.participantId, "id-number") +
    makeField("ACADEMY", participant.academy) +
    makeField("COACH", participant.coach) +
    makeField(
      "AGE / GENDER",
      `${valueText(participant.age)} / ${valueText(participant.gender)}`
    ) +
    makeField("EVENT", participant.eventType) +
    makeField("CATEGORY", categoryFor(participant))
  );

  const side = document.createElement("div");

  const photo = document.createElement("div");
  photo.className = "id-photo";
  photo.textContent = "AFFIX PHOTO HERE";

  const qrWrap = document.createElement("div");
  qrWrap.className = "id-qr-wrap";

  const qr = document.createElement("div");
  qr.className = "id-qr";

  const scanText = document.createElement("small");
  scanText.textContent = "SCAN TO CHECK IN";

  qrWrap.append(qr, scanText);
  side.append(photo, qrWrap);

  body.append(details, side);

  const footer = document.createElement("footer");
  footer.className = "id-card-footer";
  footer.textContent = "SUNIL MARTIAL ARTS • PARTICIPANT PASS";

  card.append(header, body, footer);

  if (participant.participantId && window.QRCode) {
    new QRCode(qr, {
      text: String(participant.participantId).trim(),
      width: 240,
      height: 240,
      correctLevel: QRCode.CorrectLevel.H
    });
  } else {
    qr.textContent = "QR unavailable";
  }

  return card;
}

function renderCards(participants) {
  cardsGrid.replaceChildren();

  resultCount.textContent =
    `${participants.length} participant card${participants.length === 1 ? "" : "s"} shown`;

  if (!participants.length) {
    const empty = document.createElement("p");
    empty.className = "empty-cards-message";
    empty.textContent = "No matching participant cards found.";
    cardsGrid.append(empty);
    return;
  }

  for (let index = 0; index < participants.length; index += 4) {
    const sheet = document.createElement("div");
    sheet.className = "print-sheet";

    participants.slice(index, index + 4).forEach(participant => {
      sheet.append(createCard(participant));
    });

    cardsGrid.append(sheet);
  }
}

function applySearch() {
  const term = cardSearch.value.trim().toLowerCase();
  const coach = coachFilter.value.toLowerCase();

  const filtered = allParticipants.filter(participant => {
    const searchable = [
      participant.name,
      participant.participantId,
      participant.coach,
      participant.academy,
      participant.age,
      participant.weight,
      participant.gender,
      participant.eventType,
      participant.division,
      participant.kataCategory,
      participant.kumiteCategory
    ]
      .map(value => String(value ?? ""))
      .join(" ")
      .toLowerCase();

    return searchable.includes(term) &&
      (!coach || String(participant.coach ?? "").toLowerCase() === coach);
  });

  renderCards(filtered);
}

function populateCoachFilters() {
  const coaches = [
    ...new Set(
      allParticipants
        .map(participant => valueText(participant.coach))
        .filter(coach => coach !== "-")
    )
  ].sort((a, b) => a.localeCompare(b));

  coachFilter.replaceChildren(new Option("All coaches", ""));
  absentCoachFilter.replaceChildren(new Option("All coaches", ""));

  coaches.forEach(coach => {
    coachFilter.add(new Option(coach, coach));
    absentCoachFilter.add(new Option(coach, coach));
  });
}

function getAbsentParticipants(coach = "") {
  return allParticipants
    .filter(participant => participant.checkedIn !== true)
    .filter(participant =>
      !coach ||
      String(participant.coach ?? "").toLowerCase() === coach.toLowerCase()
    )
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

function buildAbsentRows(participants) {
  return participants.map((participant, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${escapeHTML(valueText(participant.name))}</td>
      <td>${escapeHTML(valueText(participant.age))}</td>
      <td>${escapeHTML(valueText(participant.weight))}</td>
      <td>${escapeHTML(valueText(participant.coach))}</td>
    </tr>
  `).join("");
}

function renderAbsentPreview() {
  const participants = getAbsentParticipants();

  absentCount.textContent =
    `${participants.length} participant${participants.length === 1 ? "" : "s"} not checked in`;

  absentPreviewBody.innerHTML = buildAbsentRows(participants);

  if (!participants.length) {
    absentPreviewBody.innerHTML = `
      <tr>
        <td colspan="5">No participants are currently pending check-in.</td>
      </tr>
    `;
  }
}

function loadAbsentPrintReport(participants) {
  absentPrintBody.innerHTML = buildAbsentRows(participants);

  $("reportChampionshipName").textContent =
    championshipSettings.championshipName;
}

async function loadSettings() {
  try {
    const snapshot = await getDoc(doc(db, "appSettings", "championship"));

    if (snapshot.exists()) {
      championshipSettings = {
        ...championshipSettings,
        ...snapshot.data()
      };
    }
  } catch (error) {
    console.error("Unable to load championship settings:", error);
  }
}

async function loadCards() {
  resultCount.textContent = "Loading participant cards...";

  try {
    await loadSettings();

    const snapshot = await getDocs(collection(db, "participants"));

    allParticipants = snapshot.docs
      .map(document => ({
        id: document.id,
        ...document.data()
      }))
      .sort((a, b) =>
        String(a.name ?? "").localeCompare(String(b.name ?? ""))
      );

    populateCoachFilters();
    applySearch();
    renderAbsentPreview();

  } catch (error) {
    console.error("Unable to load participants:", error);

    resultCount.textContent =
      "Could not load participants. Check connection and Firestore permissions.";

    cardsGrid.replaceChildren();
  }
}

function waitForImagesAndQR() {
  return new Promise(resolve => {
    const images = [...document.querySelectorAll("#cardsGrid img")];

    const waits = images.map(image => {
      if (image.complete) return Promise.resolve();

      return new Promise(done => {
        image.onload = done;
        image.onerror = done;
      });
    });

    Promise.all(waits).then(() => setTimeout(resolve, 300));
  });
}

async function printCards(participants) {
  if (!participants.length) {
    alert("There are no participant cards to print.");
    return;
  }

  currentPrintMode = "cards";
  renderCards(participants);

  document.body.classList.remove("print-report");
  document.body.classList.add("print-cards");

  await waitForImagesAndQR();
  window.print();
}

function printAbsentReport(participants) {
  if (!participants.length) {
    alert("There are no pending participants in this report.");
    return;
  }

  currentPrintMode = "report";
  loadAbsentPrintReport(participants);

  document.body.classList.remove("print-cards");
  document.body.classList.add("print-report");

  window.print();
}

cardSearch.addEventListener("input", applySearch);
coachFilter.addEventListener("change", applySearch);

printAllBtn.addEventListener("click", () => {
  printCards(allParticipants);
});

printCoachBtn.addEventListener("click", () => {
  const coach = coachFilter.value;

  if (!coach) {
    alert("Select a coach first.");
    return;
  }

  const selected = allParticipants.filter(participant =>
    String(participant.coach ?? "").toLowerCase() === coach.toLowerCase()
  );

  printCards(selected);
});

absentCoachFilter.addEventListener("change", () => {
  const selected = getAbsentParticipants(absentCoachFilter.value);

  absentCount.textContent =
    `${selected.length} participant${selected.length === 1 ? "" : "s"} not checked in for selected coach`;
});

$("printAllAbsentBtn").addEventListener("click", () => {
  printAbsentReport(getAbsentParticipants());
});

$("printCoachAbsentBtn").addEventListener("click", () => {
  const coach = absentCoachFilter.value;

  if (!coach) {
    alert("Select a coach first.");
    return;
  }

  printAbsentReport(getAbsentParticipants(coach));
});

window.addEventListener("afterprint", () => {
  document.body.classList.remove("print-cards", "print-report");

  if (currentPrintMode === "cards") {
    applySearch();
  }

  currentPrintMode = null;
});

loadCards();
