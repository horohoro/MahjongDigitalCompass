// Immutable-style game state machine with full undo stack and localStorage persistence

import {
  DEFAULT_RULES,
  WINDS,
  calculateRonTransfer,
  calculateRyuukyokuTransfer,
  calculateTsumoTransfer,
  calculateWallBreak,
  getRoundInfo,
  getSeatWindIndex,
} from './scoring.js';

export const STORAGE_KEY = 'mahjong_digital_compass_v1';
const MAX_UNDO_DEPTH = 60;

export function createInitialState({
  names = ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
  initialEastSeat = 0,
  rules = {},
} = {}) {
  const mergedRules = {
    ...DEFAULT_RULES,
    ...rules,
    uma: Array.isArray(rules.uma) ? [...rules.uma] : [...DEFAULT_RULES.uma],
  };

  return {
    version: 1,
    gameId: `g_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    rules: mergedRules,
    initialEastSeat,
    roundIndex: 0, // 0..3 East, 4..7 South, 8..11 West, 12..15 North
    honba: 0,
    kyoutaku: 0,
    players: [0, 1, 2, 3].map((seat) => ({
      seat,
      name: (names[seat] && names[seat].trim()) || `Player ${seat + 1}`,
      score: mergedRules.startPoints,
      riichi: false,
    })),
    lastDice: null, // { d1, d2, sum, wallSeat, ... }
    lastDeltas: null, // [d0, d1, d2, d3] for transient UI highlight
    history: [], // Chronological hand / action log entries
    undoStack: [], // Snapshots of previous states (without nested undoStack)
    gameEndedPromptShown: false,
  };
}

export function getDealerSeat(state) {
  return (state.initialEastSeat + state.roundIndex) % 4;
}

export function getMaxRounds(rules) {
  if (rules.gameLength === 'tonpuu') return 4;
  if (rules.gameLength === 'hanchan') return 8;
  return Infinity;
}

function cloneCore(state) {
  return {
    version: state.version,
    gameId: state.gameId || `g_${Date.now()}`,
    rules: { ...state.rules, uma: [...state.rules.uma] },
    initialEastSeat: state.initialEastSeat,
    roundIndex: state.roundIndex,
    honba: state.honba,
    kyoutaku: state.kyoutaku,
    players: state.players.map((p) => ({ ...p })),
    lastDice: state.lastDice ? { ...state.lastDice } : null,
    lastDeltas: null,
    history: state.history.map((h) => ({ ...h })),
    gameEndedPromptShown: state.gameEndedPromptShown,
  };
}

function withUndo(state, mutator) {
  const snapshot = cloneCore(state);
  const next = cloneCore(state);
  const result = mutator(next);
  if (result === false) return state;

  const undoStack = [...state.undoStack, snapshot].slice(-MAX_UNDO_DEPTH);
  return {
    ...next,
    undoStack,
  };
}

function formatRoundTag(state) {
  const info = getRoundInfo(state.roundIndex);
  return state.honba > 0 ? `${info.jpLabel} ${state.honba}本場` : info.jpLabel;
}

/**
 * Toggle Riichi declaration for a seat.
 * Returns { state, action: 'declared' | 'cancelled' | 'insufficient_points' }.
 */
export function toggleRiichi(state, seat, { allowNegative = false } = {}) {
  const player = state.players[seat];
  if (!player) return { state, action: 'noop' };

  if (player.riichi) {
    // Cancel mistaken Riichi declaration
    const nextState = withUndo(state, (draft) => {
      draft.players[seat].riichi = false;
      draft.players[seat].score += 1000;
      draft.kyoutaku = Math.max(0, draft.kyoutaku - 1);
      draft.lastDeltas = [0, 0, 0, 0];
      draft.lastDeltas[seat] = 1000;
      draft.history.unshift({
        id: Date.now() + Math.random(),
        timestamp: Date.now(),
        type: 'riichi_cancel',
        roundTag: formatRoundTag(state),
        summary: `${draft.players[seat].name} cancelled Riichi (+1,000)`,
        deltas: [...draft.lastDeltas],
      });
    });
    return { state: nextState, action: 'cancelled' };
  }

  if (!allowNegative && player.score < 1000) {
    return { state, action: 'insufficient_points' };
  }

  const nextState = withUndo(state, (draft) => {
    draft.players[seat].riichi = true;
    draft.players[seat].score -= 1000;
    draft.kyoutaku += 1;
    draft.lastDeltas = [0, 0, 0, 0];
    draft.lastDeltas[seat] = -1000;
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'riichi',
      roundTag: formatRoundTag(state),
      summary: `${draft.players[seat].name} called Riichi (-1,000)`,
      deltas: [...draft.lastDeltas],
    });
  });

  return { state: nextState, action: 'declared' };
}

/**
 * Manually adjust Honba count (+/- delta).
 */
export function adjustHonba(state, delta) {
  const target = Math.max(0, state.honba + delta);
  if (target === state.honba) return state;

  return withUndo(state, (draft) => {
    draft.honba = target;
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'honba',
      roundTag: formatRoundTag(state),
      summary: `Honba set to ${target}本場 (${delta > 0 ? '+' : ''}${delta})`,
      deltas: [0, 0, 0, 0],
    });
  });
}

/**
 * Roll 2d6 (or accept explicit d1/d2 for deterministic testing) and compute wall break.
 */
export function rollDiceForWall(state, d1, d2) {
  const die1 = d1 ?? (Math.floor(Math.random() * 6) + 1);
  const die2 = d2 ?? (Math.floor(Math.random() * 6) + 1);
  const dealerSeat = getDealerSeat(state);
  const wallBreak = calculateWallBreak(die1, die2, dealerSeat);

  // Rolling dice doesn't need to pollute score undo stack, keep lightweight
  return {
    ...state,
    lastDice: {
      ...wallBreak,
      rolledAt: Date.now(),
      roundIndex: state.roundIndex,
      honba: state.honba,
    },
    lastDeltas: null,
  };
}

export function clearDiceIndicator(state) {
  return {
    ...state,
    lastDice: null,
  };
}

function advanceRoundAfterHand(draft, { dealerRenchan, isDraw }) {
  // Clear all active riichi flags on players
  for (const p of draft.players) {
    p.riichi = false;
  }
  // Clear wall-break beacon for next hand
  draft.lastDice = null;

  if (!isDraw) {
    draft.kyoutaku = 0;
  }

  if (dealerRenchan) {
    draft.honba += 1;
  } else {
    draft.roundIndex += 1;
    draft.honba = isDraw ? draft.honba + 1 : 0;
  }
}

/**
 * Check if game has reached a natural end condition (past final round or bust/tobi).
 */
export function evaluateGameStatus(state) {
  const maxRounds = getMaxRounds(state.rules);
  const finishedRounds = state.roundIndex >= maxRounds;
  const bustedPlayers = state.players.filter((p) => p.score < 0);
  const isBust = state.rules.tobiPrompt && bustedPlayers.length > 0;
  return {
    shouldPromptSettlement: finishedRounds || isBust,
    reason: finishedRounds ? 'completed' : isBust ? 'bust' : null,
    bustedPlayers,
  };
}

/**
 * Apply a Tsumo win (with optional Pao liability on Yakuman).
 */
export function applyTsumo(
  state,
  { winnerSeat, han, fu, yakumanMultiplier = 0, paoSeat = null, paoAllYakuman = true }
) {
  const dealerSeat = getDealerSeat(state);
  const transfer = calculateTsumoTransfer({
    winnerSeat,
    dealerSeat,
    han,
    fu,
    yakumanMultiplier,
    paoSeat,
    paoAllYakuman,
    honba: state.honba,
    kyoutaku: state.kyoutaku,
    rules: state.rules,
  });

  const roundTag = formatRoundTag(state);

  const nextState = withUndo(state, (draft) => {
    for (let s = 0; s < 4; s++) {
      draft.players[s].score += transfer.deltas[s];
    }
    const winner = draft.players[winnerSeat];
    const wind = WINDS[getSeatWindIndex(winnerSeat, dealerSeat)].kanji;
    const paoTag =
      transfer.paoSeat !== null
        ? ` • Pao: ${draft.players[transfer.paoSeat].name}`
        : '';
    draft.lastDeltas = [...transfer.deltas];
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'tsumo',
      roundTag,
      summary: `${winner.name} (${wind}) Tsumo — ${transfer.hand.tier} (${transfer.hand.display})${paoTag}`,
      detail: `Winner +${transfer.deltas[winnerSeat].toLocaleString()}${transfer.riichiBonus ? ` (incl. ${transfer.riichiBonus.toLocaleString()} riichi)` : ''}`,
      deltas: [...transfer.deltas],
    });
    advanceRoundAfterHand(draft, { dealerRenchan: transfer.dealerRenchan, isDraw: false });
  });

  return { state: nextState, transfer };
}

/**
 * Apply a Single / Double / Triple Ron (with optional per-winner Pao split on Yakuman).
 */
export function applyRon(state, { loserSeat, winners }) {
  const dealerSeat = getDealerSeat(state);
  const transfer = calculateRonTransfer({
    loserSeat,
    dealerSeat,
    winners,
    honba: state.honba,
    kyoutaku: state.kyoutaku,
    rules: state.rules,
  });

  const roundTag = formatRoundTag(state);

  const nextState = withUndo(state, (draft) => {
    for (let s = 0; s < 4; s++) {
      draft.players[s].score += transfer.deltas[s];
    }
    const loser = draft.players[loserSeat];
    const ronLabel =
      transfer.winnerCount === 3
        ? 'Triple Ron'
        : transfer.winnerCount === 2
        ? 'Double Ron'
        : 'Ron';

    const winnerSummaries = transfer.breakdown.map((b) => {
      const p = draft.players[b.seat];
      const paoNote =
        b.paoSeat !== null ? ` [Pao: ${draft.players[b.paoSeat].name}]` : '';
      return `${p.name} ${b.hand.tier} (${b.hand.display})${paoNote}`;
    });

    const paoDetail =
      transfer.totalPaoSplitPay > 0
        ? ` • Pao split -${transfer.totalPaoSplitPay.toLocaleString()}`
        : '';

    draft.lastDeltas = [...transfer.deltas];
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'ron',
      roundTag,
      summary: `${ronLabel} off ${loser.name}: ${winnerSummaries.join(' & ')}`,
      detail: `${loser.name} -${transfer.totalLoserPay.toLocaleString()}${paoDetail}${transfer.riichiBonus ? ` • Pot +${transfer.riichiBonus.toLocaleString()}` : ''}`,
      deltas: [...transfer.deltas],
    });
    advanceRoundAfterHand(draft, { dealerRenchan: transfer.dealerRenchan, isDraw: false });
  });

  return { state: nextState, transfer };
}

/**
 * Apply Exhaustive Draw (Ryuukyoku).
 */
export function applyExhaustiveDraw(state, tenpaiSeats) {
  const dealerSeat = getDealerSeat(state);
  const transfer = calculateRyuukyokuTransfer(tenpaiSeats, dealerSeat);
  const roundTag = formatRoundTag(state);

  const nextState = withUndo(state, (draft) => {
    for (let s = 0; s < 4; s++) {
      draft.players[s].score += transfer.deltas[s];
    }
    const names = transfer.tenpaiSeats.map((s) => draft.players[s].name);
    const summary =
      names.length === 0
        ? 'Exhaustive Draw — All Noten'
        : names.length === 4
        ? 'Exhaustive Draw — All Tenpai'
        : `Exhaustive Draw — Tenpai: ${names.join(', ')}`;

    draft.lastDeltas = [...transfer.deltas];
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'draw',
      roundTag,
      summary,
      detail: transfer.dealerRenchan ? 'Dealer Tenpai (Renchan, +1 Honba)' : 'Dealer Noten (Rotate, +1 Honba)',
      deltas: [...transfer.deltas],
    });
    advanceRoundAfterHand(draft, { dealerRenchan: transfer.dealerRenchan, isDraw: true });
  });

  return { state: nextState, transfer };
}

/**
 * Apply Abortive Draw (Tochuu Ryuukyoku): Renchan, +1 Honba, no score change, riichi sticks stay.
 */
export function applyAbortiveDraw(state, reason = 'Abortive Draw') {
  const roundTag = formatRoundTag(state);
  return withUndo(state, (draft) => {
    draft.lastDeltas = [0, 0, 0, 0];
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'abortive_draw',
      roundTag,
      summary: `${reason} — Renchan (+1 Honba)`,
      deltas: [0, 0, 0, 0],
    });
    advanceRoundAfterHand(draft, { dealerRenchan: true, isDraw: true });
  });
}

/**
 * Apply Chombo penalty (standard Mangan penalty: dealer pays 4,000 all = 12,000;
 * non-dealer pays 4,000 to dealer & 2,000 to others = 8,000; or flat 3,000 all / 8,000 / 12,000).
 * Hand is replayed (dealer stays, honba unchanged, current hand riichi sticks refunded).
 */
export function applyChombo(state, offenderSeat, mode = 'standard') {
  const dealerSeat = getDealerSeat(state);
  const isDealer = offenderSeat === dealerSeat;
  const deltas = [0, 0, 0, 0];

  if (mode === 'standard') {
    if (isDealer) {
      for (let s = 0; s < 4; s++) {
        deltas[s] = s === offenderSeat ? -12000 : 4000;
      }
    } else {
      for (let s = 0; s < 4; s++) {
        if (s === offenderSeat) deltas[s] = -8000;
        else if (s === dealerSeat) deltas[s] = 4000;
        else deltas[s] = 2000;
      }
    }
  } else if (mode === 'flat3000all') {
    for (let s = 0; s < 4; s++) {
      deltas[s] = s === offenderSeat ? -9000 : 3000;
    }
  }

  const roundTag = formatRoundTag(state);

  return withUndo(state, (draft) => {
    // Refund any riichi sticks placed during the voided hand
    for (let s = 0; s < 4; s++) {
      if (draft.players[s].riichi) {
        draft.players[s].riichi = false;
        draft.players[s].score += 1000;
        draft.kyoutaku = Math.max(0, draft.kyoutaku - 1);
      }
      draft.players[s].score += deltas[s];
    }
    draft.lastDeltas = [...deltas];
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'chombo',
      roundTag,
      summary: `Chombo: ${draft.players[offenderSeat].name} (${deltas[offenderSeat].toLocaleString()})`,
      detail: 'Hand replayed (dealer & honba unchanged)',
      deltas: [...deltas],
    });
  });
}

/**
 * Manual score / round / kyoutaku / honba / player name edit.
 */
export function applyManualEdit(state, { scores, names, roundIndex, honba, kyoutaku, note = 'Manual adjustment' }) {
  const roundTag = formatRoundTag(state);
  return withUndo(state, (draft) => {
    const deltas = [0, 0, 0, 0];
    if (Array.isArray(scores) && scores.length === 4) {
      for (let s = 0; s < 4; s++) {
        const nextScore = Math.round(Number(scores[s]));
        if (!Number.isNaN(nextScore)) {
          deltas[s] = nextScore - draft.players[s].score;
          draft.players[s].score = nextScore;
        }
      }
    }
    if (Array.isArray(names) && names.length === 4) {
      for (let s = 0; s < 4; s++) {
        if (typeof names[s] === 'string' && names[s].trim()) {
          draft.players[s].name = names[s].trim().slice(0, 16);
        }
      }
    }
    if (typeof roundIndex === 'number' && roundIndex >= 0 && roundIndex <= 15) {
      draft.roundIndex = Math.floor(roundIndex);
    }
    if (typeof honba === 'number' && honba >= 0) {
      draft.honba = Math.floor(honba);
    }
    if (typeof kyoutaku === 'number' && kyoutaku >= 0) {
      draft.kyoutaku = Math.floor(kyoutaku);
    }

    draft.lastDeltas = deltas.some((d) => d !== 0) ? deltas : null;
    draft.history.unshift({
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      type: 'manual',
      roundTag,
      summary: note,
      deltas,
    });
  });
}

/**
 * Update rules / preferences mid-game without resetting scores.
 */
export function updateRules(state, partialRules) {
  return {
    ...state,
    rules: {
      ...state.rules,
      ...partialRules,
      uma: Array.isArray(partialRules.uma) ? [...partialRules.uma] : [...state.rules.uma],
    },
  };
}

/**
 * Undo last state-changing action.
 */
export function undoLastAction(state) {
  if (!state.undoStack || state.undoStack.length === 0) return state;
  const previous = state.undoStack[state.undoStack.length - 1];
  return {
    ...previous,
    undoStack: state.undoStack.slice(0, -1),
    lastDeltas: null,
  };
}

export function saveStateToStorage(state, storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota / private browsing errors
  }
}

export function loadStateFromStorage(storage = globalThis.localStorage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.players) || parsed.players.length !== 4) {
      return null;
    }
    return {
      ...createInitialState(),
      ...parsed,
      rules: { ...DEFAULT_RULES, ...(parsed.rules || {}) },
      undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return null;
  }
}
