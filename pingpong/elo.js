// Elo rating maths. Everyone starts at START_ELO.
const START_ELO = 1000;
const K = 32;

// Chance (0..1) that a player rated `a` beats a player rated `b`.
function expectedScore(a, b) {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

// Points the winner gains (the loser loses the same amount).
function eloDelta(winnerElo, loserElo) {
  return Math.round(K * (1 - expectedScore(winnerElo, loserElo)));
}

module.exports = { START_ELO, K, expectedScore, eloDelta };
