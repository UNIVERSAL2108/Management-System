import { db } from "./firebase.js";
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const cardsGrid = document.getElementById("cardsGrid");
const cardSearch = document.getElementById("cardSearch");
const coachFilter = document.getElementById("coachFilter");
const resultCount = document.getElementById("resultCount");
const printAllBtn = document.getElementById("printAllBtn");
const printCoachBtn = document.getElementById("printCoachBtn");

let allParticipants = [];
let printSelection = null;

const text = (value) => String(value ?? "-").trim() || "-";

function categoryFor(participant) {
  if (participant.eventType === "Kata") return participant.kataCategory || participant.division || "-";
  if (participant.eventType === "Kumite") return participant.kumiteCategory || "-";
  if (participant.eventType === "Both") {
    return `Kata: ${text(participant.kataCategory)} | Kumite: ${text(participant.kumiteCategory)}`;
  }
  return "-";
}

function makeField(label, value, className = "") {
  const wrapper = document.createElement("div");
  wrapper.className = `id-field ${className}`.trim();
  const key = document.createElement("span");
  key.className = "id-field-label";
  key.textContent = label;
  const val = document.createElement("strong");
  val.textContent = text(value);
  wrapper.append(key, val);
  return wrapper;
}

function createCard(participant) {
  const card = document.createElement("article");
  card.className = "participant-id-card";

  const top = document.createElement("header");
  top.className = "id-card-header";
  const brand = document.createElement("div");
  brand.className = "id-card-brand";
  brand.textContent = "SMA CHAMPIONSHIP";
  const subtitle = document.createElement("span");
  subtitle.textContent = "OFFICIAL PARTICIPANT ID";
  top.append(brand, subtitle);

  const body = document.createElement("div");
  body.className = "id-card-body";
  const details = document.createElement("div");
  details.className = "id-card-details";

  const playerName = document.createElement("h2");
  playerName.className = "id-player-name";
  playerName.textContent = text(participant.name);
  details.append(playerName);
  details.append(makeField("PARTICIPANT ID", participant.participantId, "id-number"));
  details.append(makeField("ACADEMY", participant.academy));
  details.append(makeField("COACH", participant.coach));

  const meta = document.createElement("div");
  meta.className = "id-card-meta";
  meta.append(makeField("AGE / GENDER", `${text(participant.age)} / ${text(participant.gender)}`));
  meta.append(makeField("EVENT", participant.eventType));
  meta.append(makeField("CATEGORY", categoryFor(participant), "category-field"));
  details.append(meta);

  const qrWrap = document.createElement("div");
  qrWrap.className = "id-qr-wrap";
  const qr = document.createElement("div");
  qr.className = "id-qr";
  qr.setAttribute("aria-label", `QR code for ${text(participant.participantId)}`);
  qrWrap.append(qr);
  const scanText = document.createElement("small");
  scanText.textContent = "SCAN TO CHECK IN";
  qrWrap.append(scanText);

  body.append(details, qrWrap);
  const footer = document.createElement("footer");
  footer.className = "id-card-footer";
  footer.textContent = "SUNIL MARTIAL ARTS • PARTICIPANT PASS";
  card.append(top, body, footer);

  if (participant.participantId && window.QRCode) {
    new QRCode(qr, {
      text: String(participant.participantId),
      width: 112,
      height: 112,
      correctLevel: QRCode.CorrectLevel.M
    });
  } else {
    qr.textContent = "QR unavailable";
  }

  return card;
}

function renderCards(participants) {
  cardsGrid.replaceChildren();
  resultCount.textContent = `${participants.length} participant card${participants.length === 1 ? "" : "s"} shown`;

  if (!participants.length) {
    const empty = document.createElement("p");
    empty.className = "empty-cards-message";
    empty.textContent = "No matching participant cards found.";
    cardsGrid.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  participants.forEach(participant => fragment.append(createCard(participant)));
  cardsGrid.append(fragment);
}

function applySearch() {
  const term = cardSearch.value.trim().toLowerCase();
  const coach = coachFilter.value.toLowerCase();
  const filtered = allParticipants.filter(p => {
    const searchable = [
      p.name, p.participantId, p.coach, p.academy, p.age,
      p.weight, p.gender, p.eventType, p.division,
      p.kataCategory, p.kumiteCategory
    ].map(value => String(value ?? "")).join(" ").toLowerCase();
    return searchable.includes(term) && (!coach || String(p.coach ?? "").toLowerCase() === coach);
  });
  renderCards(filtered);
}

function populateCoachFilter() {
  const coaches = [...new Set(allParticipants.map(p => text(p.coach)).filter(v => v !== "-"))]
    .sort((a, b) => a.localeCompare(b));
  coachFilter.replaceChildren(new Option("All coaches", ""));
  coaches.forEach(coach => coachFilter.add(new Option(coach, coach)));
}

async function loadCards() {
  resultCount.textContent = "Loading participant cards...";
  try {
    const snapshot = await getDocs(collection(db, "participants"));
    allParticipants = snapshot.docs.map(document => ({ id: document.id, ...document.data() }))
      .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
    populateCoachFilter();
    applySearch();
  } catch (error) {
    console.error("Unable to load participant ID cards:", error);
    resultCount.textContent = "Could not load participant cards. Check your connection and Firestore permissions.";
    cardsGrid.replaceChildren();
  }
}

function printParticipants(participants) {
  if (!participants.length) {
    alert("There are no participant cards to print.");
    return;
  }
  printSelection = participants;
  renderCards(printSelection);
  // Wait for QR canvases/images to finish rendering before opening print dialog.
  setTimeout(() => window.print(), 250);
}

cardSearch.addEventListener("input", applySearch);
coachFilter.addEventListener("change", applySearch);
printAllBtn.addEventListener("click", () => printParticipants(allParticipants));
printCoachBtn.addEventListener("click", () => {
  const coach = coachFilter.value;
  if (!coach) {
    alert("Select a coach first to print that coach's cards.");
    return;
  }
  const selected = allParticipants.filter(p => String(p.coach ?? "").toLowerCase() === coach.toLowerCase());
  printParticipants(selected);
});

window.addEventListener("afterprint", () => {
  printSelection = null;
  applySearch();
});

loadCards();
