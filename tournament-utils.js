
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

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

export function smartPair(players) {
  const remaining = shuffle(players);
  const pairs = [];

  while (remaining.length) {
    const aka = remaining.shift();

    if (!remaining.length) {
      pairs.push({ aka, ao: null });
      break;
    }

    let index = remaining.findIndex(player => {
      const sameAcademy =
        !!aka.academy && aka.academy === player.academy;

      const sameCoach =
        !!aka.coach && aka.coach === player.coach;

      return !sameAcademy && !sameCoach;
    });

    if (index === -1) index = 0;

    pairs.push({
      aka,
      ao: remaining.splice(index, 1)[0]
    });
  }

  return pairs;
}

function getRoundName(index, total) {
  if (total === 1 || index === total - 1) return "Final";

  if (total >= 3 && index === total - 2) {
    return "Semi Final";
  }

  if (total >= 4 && index === total - 3) {
    return "Quarter Final";
  }

  return `Round ${index + 1}`;
}

/*
 * Generates all subsequent rounds from the first-round bouts.
 * A BYE is automatically advanced, including cascading BYEs.
 */
export function recomputeDownstream(rounds, fromRound = 0) {
  for (let r = fromRound + 1; r < rounds.length; r++) {
    const previousBouts = rounds[r - 1].bouts;
    const currentBouts = rounds[r].bouts;

    currentBouts.forEach((bout, index) => {
      const leftParent = previousBouts[index * 2] || null;
      const rightParent = previousBouts[index * 2 + 1] || null;

      bout.aka = leftParent?.winner || null;
      bout.ao = rightParent?.winner || null;

      // A missing right parent means this is a structural BYE.
      bout.isBye = !!leftParent && !rightParent;

      bout.winner = bout.isBye && bout.aka
        ? bout.aka
        : null;

      bout.winnerSide = bout.winner ? "AKA" : null;
    });
  }

  return rounds;
}

export function buildRoundsFromFirst(firstRound) {
  if (!firstRound.length) return [];

  const normalizedFirstRound = firstRound.map((bout, index) => {
    const aka = bout.aka || null;
    const ao = bout.ao || null;
    const isBye = !!aka && !ao;

    return {
      boutNo: index + 1,
      aka,
      ao,
      isBye,
      winner: isBye ? aka : (bout.winner || null),
      winnerSide: isBye ? "AKA" : (bout.winnerSide || null)
    };
  });

  const rounds = [{
    roundName: "Round 1",
    bouts: normalizedFirstRound
  }];

  let previousCount = normalizedFirstRound.length;

  while (previousCount > 1) {
    const nextCount = Math.ceil(previousCount / 2);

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
  const pairs = smartPair(players);

  const firstRound = pairs.map(pair => ({
    aka: pair.aka,
    ao: pair.ao
  }));

  return buildRoundsFromFirst(firstRound);
}

/*
 * Keeps existing results while upgrading older fixture documents.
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

  // First-round BYEs automatically advance.
  rounds[0].bouts.forEach(bout => {
    if (bout.aka && !bout.ao) {
      bout.isBye = true;

      if (!bout.winner) {
        bout.winner = bout.aka;
        bout.winnerSide = "AKA";
      }
    }
  });

  // Fill missing slots from already recorded winners.
  for (let r = 1; r < rounds.length; r++) {
    const previous = rounds[r - 1].bouts;

    rounds[r].bouts.forEach((bout, index) => {
      const leftParent = previous[index * 2] || null;
      const rightParent = previous[index * 2 + 1] || null;

      if (leftParent?.winner) {
        bout.aka = leftParent.winner;
      }

      if (rightParent?.winner) {
        bout.ao = rightParent.winner;
      }

      bout.isBye = !!leftParent && !rightParent;

      if (bout.isBye && bout.aka && !bout.winner) {
        bout.winner = bout.aka;
        bout.winnerSide = "AKA";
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
