
// tournament-utils.js

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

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

function nextPowerOfTwo(number) {
  let value = 2;

  while (value < number) {
    value *= 2;
  }

  return value;
}

function pairPlayers(players) {
  const remaining = shuffle(players);
  const pairs = [];

  while (remaining.length >= 2) {
    const aka = remaining.shift();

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

/*
 * Creates a balanced first round.
 *
 * Example:
 * 5 players = 4 first-round bouts:
 * 1 actual match + 3 BYEs.
 */
export function smartPair(players) {
  if (!players?.length) return [];

  const shuffled = shuffle(players);
  const bracketSize = nextPowerOfTwo(shuffled.length);
  const boutCount = bracketSize / 2;

  const byeCount = bracketSize - shuffled.length;

  // Select participants who receive a first-round BYE.
  const byePlayers = shuffled.splice(0, byeCount);

  // Pair the remaining participants into actual matches.
  const actualMatches = pairPlayers(shuffled);

  // Each BYE occupies its own first-round bout.
  const byeMatches = byePlayers.map(player => ({
    aka: player,
    ao: null
  }));

  // Shuffle bout positions so BYEs are distributed across the bracket.
  return shuffle([...actualMatches, ...byeMatches]);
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
 * Generates every subsequent round.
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

  // A balanced first-round bracket always has a power-of-two bout count.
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
  const firstRound = smartPair(players);

  return buildRoundsFromFirst(firstRound);
}

/*
 * Advances winners into the next round.
 * A downstream bout is automatically a BYE only if
 * its second parent bout structurally does not exist.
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
 * Normalizes previously stored rounds.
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
      bout.winner = bout.aka;
      bout.winnerSide = "AKA";
    }
  });

  // Reconnect winners to later rounds.
  for (let r = 1; r < rounds.length; r++) {
    const previous = rounds[r - 1].bouts;

    rounds[r].bouts.forEach((bout, index) => {
      const leftParent = previous[index * 2] || null;
      const rightParent = previous[index * 2 + 1] || null;

      const nextAka = leftParent?.winner || null;
      const nextAo = rightParent?.winner || null;

      bout.aka = nextAka;
      bout.ao = nextAo;

      bout.isBye = !!leftParent && !rightParent;

      if (bout.isBye && nextAka) {
        bout.winner = nextAka;
        bout.winnerSide = "AKA";
      } else {
        const winnerStillPresent =
          bout.winner &&
          (
            bout.winner.id === nextAka?.id ||
            bout.winner.id === nextAo?.id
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
