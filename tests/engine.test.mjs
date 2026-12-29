import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_RULES,
  calculateHandScore,
  calculateRonTransfer,
  calculateRyuukyokuTransfer,
  calculateSettlement,
  calculateTsumoTransfer,
  calculateWallBreak,
  getRoundInfo,
  getSeatWindIndex,
  getValidFuForHand,
} from '../js/scoring.js';
import {
  adjustHonba,
  applyAbortiveDraw,
  applyChombo,
  applyExhaustiveDraw,
  applyRon,
  applyTsumo,
  createInitialState,
  evaluateGameStatus,
  getDealerSeat,
  rollDiceForWall,
  toggleRiichi,
  undoLastAction,
} from '../js/state.js';
import {
  buildExportBundle,
  buildGameArchiveRecord,
  computePlayerStats,
  deleteArchiveRecord,
  mergeArchiveImport,
  upsertArchiveRecord,
} from '../js/archive.js';

test('Classic Riichi score table spot-checks (Ron & Tsumo, Dealer & Non-Dealer)', () => {
  // 1 han 30 fu
  assert.equal(calculateHandScore({ han: 1, fu: 30, isDealer: false, winType: 'ron' }).ronPay, 1000);
  assert.equal(calculateHandScore({ han: 1, fu: 30, isDealer: true, winType: 'ron' }).ronPay, 1500);
  const t130 = calculateHandScore({ han: 1, fu: 30, isDealer: false, winType: 'tsumo' });
  assert.equal(t130.tsumoNonDealerPay, 300);
  assert.equal(t130.tsumoDealerPay, 500);
  assert.equal(calculateHandScore({ han: 1, fu: 30, isDealer: true, winType: 'tsumo' }).tsumoAllPay, 500);

  // 2 han 20 fu (Pinfu Tsumo)
  const pinfu = calculateHandScore({ han: 2, fu: 20, isDealer: false, winType: 'tsumo' });
  assert.equal(pinfu.tsumoNonDealerPay, 400);
  assert.equal(pinfu.tsumoDealerPay, 700);
  assert.equal(calculateHandScore({ han: 2, fu: 20, isDealer: true, winType: 'tsumo' }).tsumoAllPay, 700);

  // 2 han 25 fu (Chiitoitsu Ron)
  assert.equal(calculateHandScore({ han: 2, fu: 25, isDealer: false, winType: 'ron' }).ronPay, 1600);
  assert.equal(calculateHandScore({ han: 2, fu: 25, isDealer: true, winType: 'ron' }).ronPay, 2400);

  // 3 han 30 fu
  assert.equal(calculateHandScore({ han: 3, fu: 30, isDealer: false, winType: 'ron' }).ronPay, 3900);
  assert.equal(calculateHandScore({ han: 3, fu: 30, isDealer: true, winType: 'ron' }).ronPay, 5800);
  const t330 = calculateHandScore({ han: 3, fu: 30, isDealer: false, winType: 'tsumo' });
  assert.equal(t330.tsumoNonDealerPay, 1000);
  assert.equal(t330.tsumoDealerPay, 2000);

  // 4 han 25 fu (Chiitoitsu) must NOT trigger Kiriage Mangan
  const chiitoi4 = calculateHandScore({ han: 4, fu: 25, isDealer: false, winType: 'ron', rules: { ...DEFAULT_RULES, kiriageMangan: true } });
  assert.equal(chiitoi4.ronPay, 6400);
  assert.equal(chiitoi4.isKiriage, false);

  // 4 han 40 fu = natural Mangan regardless of Kiriage
  assert.equal(calculateHandScore({ han: 4, fu: 40, isDealer: false, winType: 'ron', rules: { ...DEFAULT_RULES, kiriageMangan: false } }).ronPay, 8000);
  assert.equal(calculateHandScore({ han: 3, fu: 70, isDealer: true, winType: 'ron', rules: { ...DEFAULT_RULES, kiriageMangan: false } }).ronPay, 12000);
});

test('Kiriage Mangan ON vs OFF for 4 han 30 fu and 3 han 60 fu', () => {
  const on = { ...DEFAULT_RULES, kiriageMangan: true };
  const off = { ...DEFAULT_RULES, kiriageMangan: false };

  // 4 han 30 fu
  assert.equal(calculateHandScore({ han: 4, fu: 30, isDealer: false, winType: 'ron', rules: on }).ronPay, 8000);
  assert.equal(calculateHandScore({ han: 4, fu: 30, isDealer: true, winType: 'ron', rules: on }).ronPay, 12000);
  assert.equal(calculateHandScore({ han: 4, fu: 30, isDealer: false, winType: 'ron', rules: off }).ronPay, 7700);
  assert.equal(calculateHandScore({ han: 4, fu: 30, isDealer: true, winType: 'ron', rules: off }).ronPay, 11600);

  // 3 han 60 fu
  const t360On = calculateHandScore({ han: 3, fu: 60, isDealer: false, winType: 'tsumo', rules: on });
  assert.equal(t360On.tsumoNonDealerPay, 2000);
  assert.equal(t360On.tsumoDealerPay, 4000);
  assert.equal(t360On.isKiriage, true);

  const t360Off = calculateHandScore({ han: 3, fu: 60, isDealer: false, winType: 'tsumo', rules: off });
  assert.equal(t360Off.tsumoNonDealerPay, 2000);
  assert.equal(t360Off.tsumoDealerPay, 3900);
});

test('Limit hands: Mangan, Haneman, Baiman, Sanbaiman, Kazoe Yakuman, and Multi-Yakuman', () => {
  assert.equal(calculateHandScore({ han: 5, isDealer: false, winType: 'ron' }).ronPay, 8000);
  assert.equal(calculateHandScore({ han: 6, isDealer: false, winType: 'ron' }).ronPay, 12000);
  assert.equal(calculateHandScore({ han: 7, isDealer: true, winType: 'ron' }).ronPay, 18000);
  assert.equal(calculateHandScore({ han: 8, isDealer: false, winType: 'ron' }).ronPay, 16000);
  assert.equal(calculateHandScore({ han: 10, isDealer: true, winType: 'tsumo' }).tsumoAllPay, 8000);
  assert.equal(calculateHandScore({ han: 11, isDealer: false, winType: 'ron' }).ronPay, 24000);
  assert.equal(calculateHandScore({ han: 12, isDealer: true, winType: 'ron' }).ronPay, 36000);

  // Kazoe Yakuman ON vs OFF
  assert.equal(calculateHandScore({ han: 13, isDealer: false, winType: 'ron', rules: { ...DEFAULT_RULES, kazoeYakuman: true } }).ronPay, 32000);
  assert.equal(calculateHandScore({ han: 13, isDealer: false, winType: 'ron', rules: { ...DEFAULT_RULES, kazoeYakuman: false } }).ronPay, 24000);

  // Double Yakuman dealer tsumo
  const dblYak = calculateHandScore({ yakumanMultiplier: 2, isDealer: true, winType: 'tsumo' });
  assert.equal(dblYak.tsumoAllPay, 32000);
  assert.equal(dblYak.totalBase, 96000);
});

test('Illegal fu gating rules (20 fu and 25 fu)', () => {
  assert.equal(getValidFuForHand('ron', 2).includes(20), false);
  assert.equal(getValidFuForHand('tsumo', 1).includes(20), false);
  assert.equal(getValidFuForHand('tsumo', 2).includes(20), true);

  assert.equal(getValidFuForHand('ron', 1).includes(25), false);
  assert.equal(getValidFuForHand('ron', 2).includes(25), true);
  assert.equal(getValidFuForHand('tsumo', 2).includes(25), false);
  assert.equal(getValidFuForHand('tsumo', 3).includes(25), true);
});

test('Wall-breaking direction & stack count for all sums 2..12 across dealer seats', () => {
  // Dealer at seat 0 (Bottom)
  assert.equal(calculateWallBreak(1, 1, 0).wallSeat, 1); // 2 -> Right (South)
  assert.equal(calculateWallBreak(1, 2, 0).wallSeat, 2); // 3 -> Top (West)
  assert.equal(calculateWallBreak(2, 2, 0).wallSeat, 3); // 4 -> Left (North)
  assert.equal(calculateWallBreak(2, 3, 0).wallSeat, 0); // 5 -> Dealer (East)
  assert.equal(calculateWallBreak(3, 3, 0).wallSeat, 1); // 6 -> Right
  assert.equal(calculateWallBreak(3, 4, 0).wallSeat, 2); // 7 -> Top
  assert.equal(calculateWallBreak(4, 4, 0).wallSeat, 3); // 8 -> Left
  assert.equal(calculateWallBreak(4, 5, 0).wallSeat, 0); // 9 -> Dealer
  assert.equal(calculateWallBreak(5, 5, 0).wallSeat, 1); // 10 -> Right
  assert.equal(calculateWallBreak(5, 6, 0).wallSeat, 2); // 11 -> Top
  assert.equal(calculateWallBreak(6, 6, 0).wallSeat, 3); // 12 -> Left

  // Dealer rotated to seat 2 (Top): sum 7 (Toimen of dealer) -> seat 0 (Bottom), 7 from right / 10 from left
  const w7 = calculateWallBreak(3, 4, 2);
  assert.equal(w7.wallSeat, 0);
  assert.equal(w7.wallWind.kanji, '西');
  assert.equal(w7.stacksFromRight, 7);
  assert.equal(w7.stacksFromLeft, 10);
});

test('Double Ron priority (Atamahane for Riichi pot & Honba) and dealer Renchan', () => {
  // Discarder is seat 1 (South). Winners are seat 0 (Dealer/East) and seat 2 (West).
  // Counter-clockwise order after seat 1: seat 2 (dist 1) is priority, seat 0 (dist 3) is second!
  const res = calculateRonTransfer({
    loserSeat: 1,
    dealerSeat: 0,
    winners: [
      { seat: 0, han: 3, fu: 30 }, // Dealer 5,800
      { seat: 2, han: 2, fu: 30 }, // Non-dealer 2,000
    ],
    honba: 2,    // +600 to priority winner (seat 2)
    kyoutaku: 3, // +3,000 to priority winner (seat 2)
  });

  assert.equal(res.priorityWinnerSeat, 2);
  assert.equal(res.dealerRenchan, true); // Dealer (seat 0) won!
  assert.equal(res.deltas[2], 2000 + 600 + 3000); // 5,600
  assert.equal(res.deltas[0], 5800);              // 5,800
  assert.equal(res.deltas[1], -(2000 + 600 + 5800)); // -8,400
  assert.equal(res.deltas[3], 0);
  // Conservation check: sum of deltas equals kyoutaku * 1000
  assert.equal(res.deltas.reduce((a, b) => a + b, 0), 3000);
});

test('Tsumo transfer with Honba & Kyoutaku conserves total table points', () => {
  const res = calculateTsumoTransfer({
    winnerSeat: 1,
    dealerSeat: 0,
    han: 5, // Mangan 2000/4000
    fu: 30,
    honba: 2,    // +200 per player (+600 total)
    kyoutaku: 1, // +1,000
  });

  assert.deepEqual(res.deltas, [-4200, 9600, -2200, -2200]);
  assert.equal(res.dealerRenchan, false);
  assert.equal(res.deltas.reduce((a, b) => a + b, 0), 1000);
});

test('Exhaustive Draw (Ryuukyoku) payouts for 0, 1, 2, 3, 4 tenpai', () => {
  assert.deepEqual(calculateRyuukyokuTransfer([], 0).deltas, [0, 0, 0, 0]);
  assert.deepEqual(calculateRyuukyokuTransfer([0], 0).deltas, [3000, -1000, -1000, -1000]);
  assert.equal(calculateRyuukyokuTransfer([0], 0).dealerRenchan, true);

  assert.deepEqual(calculateRyuukyokuTransfer([1, 3], 0).deltas, [-1500, 1500, -1500, 1500]);
  assert.equal(calculateRyuukyokuTransfer([1, 3], 0).dealerRenchan, false);

  assert.deepEqual(calculateRyuukyokuTransfer([0, 1, 2], 0).deltas, [1000, 1000, 1000, -3000]);
  assert.deepEqual(calculateRyuukyokuTransfer([0, 1, 2, 3], 0).deltas, [0, 0, 0, 0]);
});

test('Full game flow state machine: Riichi, Honba, Ron, Draw, Chombo, Undo, Round rotation', () => {
  let st = createInitialState({ names: ['A', 'B', 'C', 'D'], initialEastSeat: 0 });
  assert.equal(getDealerSeat(st), 0);
  assert.equal(getSeatWindIndex(1, 0), 1); // South

  // Player B calls Riichi
  let r = toggleRiichi(st, 1);
  assert.equal(r.action, 'declared');
  st = r.state;
  assert.equal(st.players[1].score, 24000);
  assert.equal(st.kyoutaku, 1);

  // Player A (Dealer) wins by Tsumo: 2 han 30 fu -> 1,000 all + 1,000 riichi pot = +4,000
  st = applyTsumo(st, { winnerSeat: 0, han: 2, fu: 30 }).state;
  assert.equal(st.players[0].score, 29000);
  assert.equal(st.players[1].score, 23000);
  assert.equal(st.players[2].score, 24000);
  assert.equal(st.players[3].score, 24000);
  assert.equal(st.kyoutaku, 0);
  assert.equal(st.roundIndex, 0); // Renchan!
  assert.equal(st.honba, 1);

  // Exhaustive draw: only seat 2 is tenpai -> dealer (0) is noten -> rotate to East 2, honba becomes 2!
  st = applyExhaustiveDraw(st, [2]).state;
  assert.equal(st.roundIndex, 1);
  assert.equal(getDealerSeat(st), 1);
  assert.equal(st.honba, 2);
  assert.equal(st.players[2].score, 27000);

  // Manual honba +1 -> 3 honba
  st = adjustHonba(st, 1);
  assert.equal(st.honba, 3);

  // Abortive draw -> dealer stays (seat 1), honba becomes 4
  st = applyAbortiveDraw(st, 'Suufon Renda');
  assert.equal(st.roundIndex, 1);
  assert.equal(st.honba, 4);

  // Chombo by seat 2 (non-dealer; dealer is seat 1): pays 4,000 to dealer (1) and 2,000 to 0 & 3
  const beforeChombo = st.players.map((p) => p.score);
  st = applyChombo(st, 2, 'standard');
  assert.equal(st.players[2].score, beforeChombo[2] - 8000);
  assert.equal(st.players[1].score, beforeChombo[1] + 4000);
  assert.equal(st.players[0].score, beforeChombo[0] + 2000);
  assert.equal(st.players[3].score, beforeChombo[3] + 2000);
  assert.equal(st.honba, 4); // Unchanged on Chombo

  // Undo restores pre-chombo state cleanly
  st = undoLastAction(st);
  assert.deepEqual(st.players.map((p) => p.score), beforeChombo);

  // Non-dealer Ron resets honba to 0 and rotates to East 3
  st = applyRon(st, { loserSeat: 1, winners: [{ seat: 3, han: 5, fu: 30 }] }).state;
  assert.equal(st.roundIndex, 2);
  assert.equal(st.honba, 0);
  assert.equal(getRoundInfo(st.roundIndex).jpLabel, '東3局');

  // Verify table sum conservation (100,000 across all 4 players + kyoutaku)
  const totalPts = st.players.reduce((acc, p) => acc + p.score, 0) + st.kyoutaku * 1000;
  assert.equal(totalPts, 100000);

  // Dice roll attaches wall break without mutating scores
  st = rollDiceForWall(st, 3, 4);
  assert.equal(st.lastDice.sum, 7);
});

test('Uma / Oka Settlement zero-sum check, leftover kyoutaku, and tie-breaking', () => {
  // Standard 25k start / 30k return / 10-30 Uma with leftover 2 riichi sticks
  const s1 = calculateSettlement({
    players: [
      { seat: 0, name: 'A', score: 38000 },
      { seat: 1, name: 'B', score: 26000 },
      { seat: 2, name: 'C', score: 20000 },
      { seat: 3, name: 'D', score: 14000 },
    ],
    initialEastSeat: 0,
    kyoutaku: 2, // +2,000 to 1st -> A has 40,000
    awardKyoutakuToFirst: true,
    rules: DEFAULT_RULES,
  });

  // A: (40000 - 30000)/1000 + 20 oka + 30 uma = +60.0
  // B: (26000 - 30000)/1000 + 10 uma = +6.0
  // C: (20000 - 30000)/1000 - 10 uma = -20.0
  // D: (14000 - 30000)/1000 - 30 uma = -46.0
  // Sum: 60 + 6 - 20 - 46 = 0.0
  assert.equal(s1.results[0].finalPoints, 60.0);
  assert.equal(s1.results[1].finalPoints, 6.0);
  assert.equal(s1.results[2].finalPoints, -20.0);
  assert.equal(s1.results[3].finalPoints, -46.0);
  assert.equal(s1.checkSum, 0);

  // Split Uma tie-breaker for exact tie at 1st/2nd
  const s2 = calculateSettlement({
    players: [
      { seat: 0, name: 'A', score: 30000 },
      { seat: 1, name: 'B', score: 30000 },
      { seat: 2, name: 'C', score: 20000 },
      { seat: 3, name: 'D', score: 20000 },
    ],
    initialEastSeat: 0,
    rules: { ...DEFAULT_RULES, tieBreak: 'split' },
  });
  // A & B split (+30 + 10)/2 = +20 uma and (+20)/2 = +10 oka -> +30.0 each!
  // C & D split (-10 + -30)/2 = -20 uma, rawDelta -10 -> -30.0 each!
  assert.equal(s2.results[0].finalPoints, 30.0);
  assert.equal(s2.results[1].finalPoints, 30.0);
  assert.equal(s2.results[2].finalPoints, -30.0);
  assert.equal(s2.results[3].finalPoints, -30.0);
  assert.equal(s2.checkSum, 0);

  // Bust / game end evaluation
  let st = createInitialState({ rules: { gameLength: 'tonpuu' } });
  assert.equal(evaluateGameStatus(st).shouldPromptSettlement, false);
  st.roundIndex = 4;
  assert.equal(evaluateGameStatus(st).reason, 'completed');
});

test('Pao (Sekininbarai) on Yakuman Tsumo: full payment + full Honba, and Double Yakuman 1x vs All', () => {
  // Non-dealer Seat 1 wins 1x Yakuman Tsumo, Seat 3 is Pao, 2 Honba, 1 Riichi stick
  const t1 = calculateTsumoTransfer({
    winnerSeat: 1,
    dealerSeat: 0,
    yakumanMultiplier: 1,
    paoSeat: 3,
    honba: 2,
    kyoutaku: 1,
  });
  // Seat 3 pays 32,000 + 600 = -32,600; Seat 0 & 2 pay 0; Winner receives 32,600 + 1,000 = +33,600
  assert.deepEqual(t1.deltas, [0, 33600, 0, -32600]);
  assert.equal(t1.deltas.reduce((a, b) => a + b, 0), 1000);

  // Dealer Seat 0 wins 1x Yakuman Tsumo, Seat 2 is Pao, 1 Honba
  const t2 = calculateTsumoTransfer({
    winnerSeat: 0,
    dealerSeat: 0,
    yakumanMultiplier: 1,
    paoSeat: 2,
    honba: 1,
    kyoutaku: 0,
  });
  assert.deepEqual(t2.deltas, [48300, 0, -48300, 0]);

  // Double Yakuman Tsumo (non-dealer Seat 1) with Pao on 1x only (e.g. Daisangen + Tsuuiisou)
  // Pao Seat 3 pays 32,000 + 300 (honba) + normal non-dealer share of 2nd yakuman (8,000) = -40,300
  // Dealer Seat 0 pays normal dealer share of 2nd yakuman (-16,000)
  // Seat 2 pays normal non-dealer share of 2nd yakuman (-8,000)
  // Winner Seat 1 gets 64,000 + 300 = +64,300
  const t3 = calculateTsumoTransfer({
    winnerSeat: 1,
    dealerSeat: 0,
    yakumanMultiplier: 2,
    paoSeat: 3,
    paoAllYakuman: false,
    honba: 1,
  });
  assert.deepEqual(t3.deltas, [-16000, 64300, -8000, -40300]);
  assert.equal(t3.deltas.reduce((a, b) => a + b, 0), 0);

  // Double Yakuman Tsumo with All 2x Pao (e.g. Daisuushi as 2x)
  const t4 = calculateTsumoTransfer({
    winnerSeat: 1,
    dealerSeat: 0,
    yakumanMultiplier: 2,
    paoSeat: 3,
    paoAllYakuman: true,
    honba: 1,
  });
  assert.deepEqual(t4.deltas, [0, 64300, 0, -64300]);
});

test('Pao (Sekininbarai) on Yakuman Ron: 50/50 split with discarder paying Honba, plus Pao == discarder', () => {
  // Non-dealer Seat 2 wins 1x Yakuman Ron off Discarder Seat 1, with Pao Seat 3, 2 Honba, 1 Kyoutaku
  // Discarder pays 16,000 + 600 = -16,600; Pao Seat 3 pays -16,000; Winner gets 32,600 + 1,000 = +33,600
  const r1 = calculateRonTransfer({
    loserSeat: 1,
    dealerSeat: 0,
    winners: [{ seat: 2, yakumanMultiplier: 1, paoSeat: 3 }],
    honba: 2,
    kyoutaku: 1,
  });
  assert.deepEqual(r1.deltas, [0, -16600, 33600, -16000]);
  assert.equal(r1.totalPaoSplitPay, 16000);
  assert.equal(r1.deltas.reduce((a, b) => a + b, 0), 1000);

  // Dealer Seat 0 wins 1x Yakuman Ron off Seat 1, with Pao Seat 3 -> 24,000 / 24,000 split
  const r2 = calculateRonTransfer({
    loserSeat: 1,
    dealerSeat: 0,
    winners: [{ seat: 0, yakumanMultiplier: 1, paoSeat: 3 }],
    honba: 1,
  });
  assert.deepEqual(r2.deltas, [48300, -24300, 0, -24000]);

  // Pao player deals in themselves (paoSeat === loserSeat): pays 100% + Honba
  const r3 = calculateRonTransfer({
    loserSeat: 3,
    dealerSeat: 0,
    winners: [{ seat: 2, yakumanMultiplier: 1, paoSeat: 3 }],
    honba: 1,
  });
  assert.deepEqual(r3.deltas, [0, 0, 32300, -32300]);
  assert.equal(r3.totalPaoSplitPay, 0);

  // Double Yakuman Ron with 1x Pao only (non-dealer):
  // Pao 1x (32,000) splits 16,000 / 16,000; non-Pao 1x (32,000) + Honba (300) paid by discarder -> discarder -48,300, pao -16,000
  const r4 = calculateRonTransfer({
    loserSeat: 1,
    dealerSeat: 0,
    winners: [{ seat: 2, yakumanMultiplier: 2, paoSeat: 3, paoAllYakuman: false }],
    honba: 1,
  });
  assert.deepEqual(r4.deltas, [0, -48300, 64300, -16000]);
  assert.equal(r4.deltas.reduce((a, b) => a + b, 0), 0);
});

test('Long-term game archive: upsert dedup, lifetime leaderboard stats, filter, export & import merge', () => {
  // Game 1 (Hanchan): Maxime wins with 40,000
  let g1 = createInitialState({ names: ['Maxime', 'Sae', 'Ken', 'Yuki'] });
  g1 = applyTsumo(g1, { winnerSeat: 0, han: 6, fu: 30 }).state; // Dealer Haneman 6000 all -> 43k, 19k, 19k, 19k
  const rec1 = buildGameArchiveRecord(g1, { umaKey: '10-30' });

  // Game 2 (Tonpuu): Sae wins via Yakuman Ron with Pao
  let g2 = createInitialState({
    names: ['maxime', 'Sae', 'Ken', 'Yuki'], // lowercase 'maxime' tests case-insensitive merge!
    rules: { gameLength: 'tonpuu' },
  });
  g2 = applyRon(g2, {
    loserSeat: 2,
    winners: [{ seat: 1, yakumanMultiplier: 1, paoSeat: 3 }],
  }).state;
  const rec2 = buildGameArchiveRecord(g2, { umaKey: '10-30' });

  // Upsert deduplicates by gameId
  let arc = upsertArchiveRecord([], rec1);
  arc = upsertArchiveRecord(arc, rec1); // duplicate save
  assert.equal(arc.length, 1);
  arc = upsertArchiveRecord(arc, rec2);
  assert.equal(arc.length, 2);

  // Leaderboard aggregates across both games (4 unique players despite 'Maxime'/'maxime')
  const statsAll = computePlayerStats(arc);
  assert.equal(statsAll.length, 4);
  const maxime = statsAll.find((p) => p.key === 'maxime');
  const sae = statsAll.find((p) => p.key === 'sae');
  assert.equal(maxime.games, 2);
  assert.equal(sae.games, 2);
  assert.equal(sae.placements[0], 1); // 1st in game 2
  assert.equal(maxime.placements[0], 1); // 1st in game 1
  // Sum of totalPoints across all 4 players is 0.0
  const sumPts = Math.round(statsAll.reduce((a, p) => a + p.totalPoints, 0) * 10) / 10;
  assert.equal(sumPts, 0);

  // Filter by tonpuu only returns 1 game per player
  const statsTonpuu = computePlayerStats(arc, { gameLengthFilter: 'tonpuu' });
  assert.equal(statsTonpuu[0].games, 1);
  assert.equal(statsTonpuu[0].name, 'Sae');

  // Export bundle + delete + re-import merges cleanly without duplicating existing games
  const exported = buildExportBundle(arc);
  assert.equal(exported.gameCount, 2);
  const afterDel = deleteArchiveRecord(arc, rec1.id);
  assert.equal(afterDel.length, 1);

  const { merged, added } = mergeArchiveImport(afterDel, exported);
  assert.equal(added, 1);
  assert.equal(merged.length, 2);
});
