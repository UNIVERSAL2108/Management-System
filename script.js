import { db } from "./firebase.js";

import {
  collection,
  addDoc,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const addBtn = document.getElementById("addBtn");

// =======================
// DIVISION ENGINE
// =======================

function getDivision(age) {

  if (age <= 5) return "Under 6";
  if (age <= 7) return "6-7 Years";
  if (age <= 9) return "8-9 Years";
  if (age <= 11) return "10-11 Years";
  if (age <= 13) return "Sub-Junior";
  if (age <= 15) return "Cadet";
  if (age <= 17) return "Junior";

  // NEW
  if (age <= 20) return "Under 21";

  return "Senior";
}

// =======================
// KUMITE CATEGORY ENGINE
// OFFICIAL KIO 2026
// =======================

function getKumiteCategory(
  age,
  gender,
  weight
) {

  const tolerance = 0.2;

  function findCategory(
    categories
  ) {

    for (
      let limit of categories
    ) {

      if (
        weight <=
        limit + tolerance
      ) {

        return `-${limit}kg`;
      }
    }

    return `+${
      categories[
        categories.length - 1
      ]
    }kg`;
  }

  // ===================
  // UNDER 6
  // ===================

  if (age <= 5) {
    return findCategory([
      15,
      20
    ]);
  }

  // ===================
  // 6–7 YEARS
  // ===================

  if (age <= 7) {
    return findCategory([
      20,
      25
    ]);
  }

  // ===================
  // 8–9 YEARS
  // ===================

  if (age <= 9) {
    return findCategory([
      25,
      30,
      35
    ]);
  }

  // ===================
  // 10–11 YEARS
  // ===================

  if (age <= 11) {
    return findCategory([
      30,
      35,
      40,
      45
    ]);
  }

  // ===================
  // SUB JUNIOR
  // 12–13
  // ===================

  if (age <= 13) {

    if (
      gender === "Male"
    ) {

      return findCategory([
        40,
        45,
        50,
        55,
        60,
        65
      ]);

    } else {

      return findCategory([
        35,
        40,
        45,
        50,
        55,
        60
      ]);
    }
  }

  // ===================
  // CADET 14–15
  // ===================

  if (age <= 15) {

    if (
      gender === "Male"
    ) {

      return findCategory([
        52,
        57,
        63,
        70
      ]);

    } else {

      return findCategory([
        47,
        54,
        61
      ]);
    }
  }

  // ===================
  // JUNIOR 16–17
  // ===================

  if (age <= 17) {

    if (
      gender === "Male"
    ) {

      return findCategory([
        55,
        61,
        68,
        76
      ]);

    } else {

      return findCategory([
        48,
        53,
        59,
        66
      ]);
    }
  }

  // ===================
  // UNDER 21
  // 18–20
  // ===================

  if (age <= 20) {

    if (
      gender === "Male"
    ) {

      return findCategory([
        55,
        60,
        67,
        75,
        84
      ]);

    } else {

      return findCategory([
        50,
        55,
        61,
        68
      ]);
    }
  }

  // ===================
  // SENIOR
  // 21+
  // ===================

  if (
    gender === "Male"
  ) {

    return findCategory([
      55,
      60,
      67,
      75,
      84
    ]);

  } else {

    return findCategory([
      50,
      55,
      61,
      68
    ]);
  }
}

// =======================
// ADD PARTICIPANT
// =======================

addBtn.addEventListener(
  "click",
  async () => {

    const name =
      document
      .getElementById(
        "name"
      )
      .value.trim();

    const age =
      Number(
        document
        .getElementById(
          "age"
        )
        .value
      );

    const weight =
      Number(
        document
        .getElementById(
          "weight"
        )
        .value
      );

    const coach =
      document
      .getElementById(
        "coach"
      )
      .value.trim();

    const academy =
      document
      .getElementById(
        "academy"
      )
      .value.trim();

    const gender =
      document
      .getElementById(
        "gender"
      )
      .value;

    const eventType =
      document
      .getElementById(
        "eventType"
      )
      .value;

    // Validation
    if (
      !name ||
      !age ||
      !weight ||
      !coach ||
      !academy ||
      !gender ||
      !eventType
    ) {

      alert(
        "Please fill all fields"
      );

      return;
    }

    try {

      const snapshot =
        await getDocs(
          collection(
            db,
            "participants"
          )
        );

      const count =
        snapshot.size + 1;

      const participantId =
        `SMA-${String(
          count
        ).padStart(
          3,
          "0"
        )}`;

      const division =
        getDivision(
          age
        );

      const kumiteCategory =
        getKumiteCategory(
          age,
          gender,
          weight
        );

      const kataCategory =
        `${division} ${gender} Kata`;

      await addDoc(
        collection(
          db,
          "participants"
        ),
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
          checkedIn:
            false,
          checkInTime:
            null,
          createdAt:
            new Date()
        }
      );

      // Keep the generated participant ID in Firestore only.
      // ID cards and QR codes are available from id-cards.html.
      alert(
`Participant added successfully!

Division: ${division}
Kumite: ${kumiteCategory}
Kata: ${kataCategory}

Open the ID Cards page to view or print the participant card.`
      );

      // Reset fields
      document.getElementById(
        "name"
      ).value = "";

      document.getElementById(
        "age"
      ).value = "";

      document.getElementById(
        "weight"
      ).value = "";

      document.getElementById(
        "coach"
      ).value = "";

      document.getElementById(
        "academy"
      ).value = "";

      document.getElementById(
        "gender"
      ).value = "";

      document.getElementById(
        "eventType"
      ).value = "";

    } catch (
      error
    ) {

      console.error(
        error
      );

      alert(
        "Error Adding Participant"
      );
    }
  }
);
