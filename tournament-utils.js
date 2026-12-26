
// tournament-utils.js

export function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

export function fixtureDocumentId(category, eventKey) {
  const prefix = eventKey === "kata" ? "kata_" : "";

  return (prefix + category)
    .replaceAll("|", "_")
    .replaceAll(" ", "");
}

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

function nextPowerOfTwo(number) {
  let value = 2;

  while (value < number) {
    value *= 2;
  }

  return value;
}

function getRoundName(index, totalRounds) {
  if (index === totalRounds - 1) return "Final";

  if (index === totalRounds - 2 && totalRounds >= 3) {
    return "Semi Final";
  }

  if (index === totalRounds - 3 && totalRounds >= 4) {
    return "Quarter Final";
  }

  return `Round ${index + 1}`;
}

/*
 * P.Ed. Bye placement sequence:
 *
 * 1. Last participant of lower half
 * 2. First participant of upper half
 * 3. First participant of lower half
 * 4. Last participant of upper half
 * 5. Beside Bye 1
 * 6. Beside Bye 2
 * 7. Beside Bye 3
 * 8. Beside Bye 4
 *
 * For the upper half: first, last, second, second-last...
 * For the lower half: last, first, second-last, second...
 */
function createByePositions(upperCount, lowerCount, upperByes, lowerByes) {
  const upperOrder = [];
  const lowerOrder = [];

  // Upper half: first, last, second, second-last...
  let left = 0;
  let right = upperCount - 1;

  while (left <= right) {
    upperOrder.push(left++);

    if (left <= right) {
      upperOrder.push(right--);
    }
  }

  // Lower half: last, first, second-last, second...
  left = 0;
  right = lowerCount - 1;

  while (left <= right) {
    lowerOrder.push(right--);

    if (left <= right) {
      lowerOrder.push(left++);
    }
  }

  const upperByePositions = new Set();
  const lowerByePositions = new Set();

  let upperCursor = 0;
  let lowerCursor = 0;

  const totalByes = upperByes + lowerByes;

  // The P.Ed. sequence starts in the lower half and alternates.
  for (let i = 0; i < totalByes; i++) {
    if (i % 2 === 0) {
      if (lowerCursor < lowerByes) {
        lowerByePositions.add(lowerOrder[lowerCursor++]);
      } else {
        upperByePositions.add(upperOrder[upperCursor++]);
      }
    } else {
      if (upperCursor < upperByes) {
        upperByePositions.add(upperOrder[upperCursor++]);
      } else {
        lowerByePositions.add(lowerOrder[lowerCursor++]);
      }
    }
  }

  return {
    upperByePositions,
    lowerByePositions
  };
}

function addByeSlots(players, byePositions) {
  const slots = [];

  players.forEach((player, index) => {
    slots.push(player);

    // Empty opponent slot = first-round BYE.
    if (byePositions.has(index)) {
      slots.push(null);
    }
  });

  return slots;
}

/*
 * Creates the first-round bouts using the P.Ed. method.
 *
 * A one-time random draw of lots assigns participants
 * to numbered positions. The BYE formula then determines
 * exactly which positions receive a BYE.
 */
export function smartPair(players) {
  if (!players?.length) return [];

  if (players.length === 1) {
    return [{
      aka: players[0],
      ao: null
    }];
  }

  // Draw of lots.
  const drawnPlayers = shuffle(players);

  const count = drawnPlayers.length;
  const bracketSize = nextPowerOfTwo(count);
  const totalByes = bracketSize - count;

  // P.Ed. upper/lower half division.
  const upperCount = count % 2 === 0
    ? count / 2
    : (count + 1) / 2;

  const lowerCount = count - upperCount;

  const upperPlayers = drawnPlayers.slice(0, upperCount);
  const lowerPlayers = drawnPlayers.slice(upperCount);

  // P.Ed. Bye distribution formula.
  let upperByes;
  let lowerByes;

  if (totalByes % 2 === 0) {
    upperByes = totalByes / 2;
    lowerByes = totalByes / 2;
  } else {
    upperByes = (totalByes - 1) / 2;
    lowerByes = (totalByes + 1) / 2;
  }

  const {
    upperByePositions,
    lowerByePositions
  } = createByePositions(
    upperCount,
    lowerCount,
    upperByes,
    lowerByes
  );

  const upperSlots = addByeSlots(
    upperPlayers,
    upperByePositions
  );

  const lowerSlots = addByeSlots(
    lowerPlayers,
    lowerByePositions
  );

  const allSlots = [...upperSlots, ...lowerSlots];

  if (allSlots.length !== bracketSize) {
    throw new Error(
      `P.Ed. bracket error: expected ${bracketSize} slots, got ${allSlots.length}.`
    );
  }

  const firstRound = [];

  for (let i = 0; i < allSlots.length; i += 2) {
    let aka = allSlots[i];
    let ao = allSlots[i + 1];

    // Ensure a BYE is always displayed as AKA vs BYE.
    if (!aka && ao) {
      aka = ao;
      ao = null;
    }

    firstRound.push({ aka, ao });
  }

  return firstRound;
}

/*
 * Generates all rounds from the first-round P.Ed. fixture.
 */
export function buildRoundsFromFirst(firstRound) {
  if (!firstRound?.length) return [];

  const rounds = [{
    roundName: "Round 1",
    bouts: firstRound.map((pair, index) => {
      const aka = pair.aka || null;
      const ao = pair.ao || null;

      const isBye = !!aka && !ao;

      return {
        boutNo: index + 1,
        aka,
        ao,
        isBye,
        winner: isBye ? aka : null,
        winnerSide: isBye ? "AKA" : null
      };
    })
  }];

  let previousCount = firstRound.length;

  while (previousCount > 1) {
    const nextCount = previousCount / 2;

    rounds.push({
      roundName: "",
      bouts: Array.from({ length: nextCount }, (_, index) => ({
        boutNo: index + 1,
        aka: null,
        ao: null,
        isBye: false,
        winner: null,
        winnerSide: null
      }))
    });

    previousCount = nextCount;
  }

  rounds.forEach((round, index) => {
    round.roundName = getRoundName(index, rounds.length);
  });

  recomputeDownstream(rounds, 0);

  return rounds;
}

export function buildRounds(players) {
  return buildRoundsFromFirst(smartPair(players));
}

/*
 * Advances winners through subsequent rounds.
 * A later-round BYE is possible only if the bracket
 * structurally has no opponent bout.
 */
export function recomputeDownstream(rounds, changedRoundIndex) {
  for (let r = changedRoundIndex + 1; r < rounds.length; r++) {
    const previousBouts = rounds[r - 1].bouts;
    const currentBouts = rounds[r].bouts;

    currentBouts.forEach((bout, index) => {
      const leftParent = previousBouts[index * 2] || null;
      const rightParent = previousBouts[index * 2 + 1] || null;

      bout.aka = leftParent?.winner || null;
      bout.ao = rightParent?.winner || null;

      bout.isBye = !!leftParent && !rightParent;

      if (bout.isBye && bout.aka) {
        bout.winner = bout.aka;
        bout.winnerSide = "AKA";
      } else {
        bout.winner = null;
        bout.winnerSide = null;
      }
    });
  }

  return rounds;
}

/*
 * Repairs previously saved brackets.
 */
export function normalizeRounds(rawRounds) {
  const rounds = JSON.parse(JSON.stringify(rawRounds || []));

  if (!rounds.length) return [];

  rounds.forEach((round, roundIndex) => {
    round.roundName ||= `Round ${roundIndex + 1}`;

    round.bouts = (round.bouts || []).map((bout, index) => ({
      boutNo: bout.boutNo || index + 1,
      aka: bout.aka || null,
      ao: bout.ao || null,
      isBye: !!bout.isBye,
      winner: bout.winner || null,
      winnerSide: bout.winnerSide || null
    }));
  });

  // Only first-round BYEs are automatically awarded.
  rounds[0].bouts.forEach(bout => {
    if (bout.aka && !bout.ao) {
      bout.isBye = true;
      bout.winner = bout.aka;
      bout.winnerSide = "AKA";
    }
  });

  for (let r = 1; r < rounds.length; r++) {
    const previous = rounds[r - 1].bouts;

    rounds[r].bouts.forEach((bout, index) => {
      const leftParent = previous[index * 2] || null;
      const rightParent = previous[index * 2 + 1] || null;

      const nextAka = leftParent?.winner || null;
      const nextAo = rightParent?.winner || null;

      const oldWinnerId = bout.winner?.id;

      bout.aka = nextAka;
      bout.ao = nextAo;

      bout.isBye = !!leftParent && !rightParent;

      if (bout.isBye && nextAka) {
        bout.winner = nextAka;
        bout.winnerSide = "AKA";
      } else {
        const winnerStillPresent =
          oldWinnerId &&
          (
            oldWinnerId === nextAka?.id ||
            oldWinnerId === nextAo?.id
          );

        if (!winnerStillPresent) {
          bout.winner = null;
          bout.winnerSide = null;
        }
      }
    });
  }

  rounds.forEach((round, index) => {
    round.roundName = getRoundName(index, rounds.length);
  });

  return rounds;
}

export function getFixtureStatus(rounds) {
  if (!rounds?.length) {
    return {
      status: "Not Started",
      isDone: false,
      finalWinner: null
    };
  }

  const finalRound = rounds[rounds.length - 1];
  const finalBout = finalRound?.bouts?.[0];

  if (finalBout?.winner) {
    return {
      status: "Done",
      isDone: true,
      finalWinner: finalBout.winner
    };
  }

  const hasWinner = rounds.some(round =>
    round.bouts.some(bout => !!bout.winner)
  );

  return {
    status: hasWinner ? "In Progress" : "Not Started",
    isDone: false,
    finalWinner: null
  };
}
