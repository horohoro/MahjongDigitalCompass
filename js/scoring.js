// Riichi Mahjong scoring, wall-breaking, and settlement engine (pure functions, zero DOM deps)

export const WINDS = [
  { key: 'E', kanji: '東', label: 'East', jp: '東' },
  { key: 'S', kanji: '南', label: 'South', jp: '南' },
  { key: 'W', kanji: '西', label: 'West', jp: '西' },
  { key: 'N', kanji: '北', label: 'North', jp: '北' },
];

export const SEAT_POSITIONS = ['bottom', 'right', 'top', 'left'];

export const VALID_FU_VALUES = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

export const DEFAULT_RULES = {
  startPoints: 25000,
  returnPoints: 30000,
  gameLength: 'hanchan', // 'hanchan' (8 rounds) | 'tonpuu' (4 rounds) | 'endless'
  kiriageMangan: true,   // Modern Japanese / M-League default: 4han 30fu & 3han 60fu -> Mangan
  kazoeYakuman: true,    // 13+ han = Yakuman (can toggle OFF for strict M-League Sanbaiman cap)
  honbaValue: 300,       // 300 total (300 on Ron, 100 per player on Tsumo)
  multiRon: true,        // Allow Double/Triple Ron (otherwise Atamahane)
  uma: [30, 10, -10, -30],
  tieBreak: 'seat',      // 'seat' (starting East priority) | 'split' (split Uma/Oka)
  tobiPrompt: true,      // Prompt to settle if any player drops below 0
  autoOrientModals: false,
};

export const UMA_PRESETS = {
  '10-30': { label: '10-30 (M-League / Tenhou)', values: [30, 10, -10, -30] },
  '10-20': { label: '10-20 (Standard)', values: [20, 10, -10, -20] },
  '5-15': { label: '5-15 (Gentle)', values: [15, 5, -5, -15] },
  '0-0': { label: 'None (0-0)', values: [0, 0, 0, 0] },
};

export function ceil100(value) {
  return Math.ceil(value / 100) * 100;
}

/**
 * Counter-clockwise distance from `fromSeat` to `toSeat` (0..3).
 * Seats are indexed counter-clockwise: 0=Bottom, 1=Right, 2=Top, 3=Left.
 */
export function ccwDistance(fromSeat, toSeat) {
  return ((toSeat - fromSeat) % 4 + 4) % 4;
}

/**
 * Seat wind index (0=East, 1=South, 2=West, 3=North) for a given seat and dealerSeat.
 */
export function getSeatWindIndex(seat, dealerSeat) {
  return ccwDistance(dealerSeat, seat);
}

/**
 * Prevalent wind index & round number (1..4) from zero-based roundIndex.
 */
export function getRoundInfo(roundIndex) {
  const prevalentWindIndex = Math.floor(roundIndex / 4) % 4;
  const roundNumber = (roundIndex % 4) + 1;
  const wind = WINDS[prevalentWindIndex];
  return {
    prevalentWindIndex,
    roundNumber,
    wind,
    jpLabel: `${wind.kanji}${roundNumber}局`,
    enLabel: `${wind.label} ${roundNumber}`,
  };
}

/**
 * Determine which fu values are legal for a given winType ('ron' | 'tsumo') and han (1..4).
 */
export function getValidFuForHand(winType, han) {
  if (han >= 5) return [];
  return VALID_FU_VALUES.filter((fu) => {
    // 20 fu is exclusively Pinfu Tsumo (requires >= 2 han: pinfu + menzen tsumo)
    if (fu === 20) {
      return winType === 'tsumo' && han >= 2;
    }
    // 25 fu is exclusively Chiitoitsu (requires >= 2 han on Ron, >= 3 han on Tsumo)
    if (fu === 25) {
      return winType === 'tsumo' ? han >= 3 : han >= 2;
    }
    return true;
  });
}

/**
 * Compute base points, limit tier label, and exact payouts (excluding honba/kyoutaku).
 *
 * @param {object} params
 * @param {number} params.han - Han count (1..13+), ignored if yakumanMultiplier > 0
 * @param {number} [params.fu=30] - Fu value (20..110), ignored for han >= 5 or yakuman
 * @param {number} [params.yakumanMultiplier=0] - 0 for normal hand, 1..6 for Yakuman..6x Yakuman
 * @param {boolean} params.isDealer - True if winner is East (Oya)
 * @param {'ron'|'tsumo'} params.winType
 * @param {object} [params.rules=DEFAULT_RULES]
 */
export function calculateHandScore({
  han,
  fu = 30,
  yakumanMultiplier = 0,
  isDealer,
  winType,
  rules = DEFAULT_RULES,
}) {
  let basic = 0;
  let tier = '';
  let tierJp = '';
  let isKiriage = false;

  if (yakumanMultiplier > 0) {
    basic = 8000 * yakumanMultiplier;
    const prefix = yakumanMultiplier === 1 ? '' : `${yakumanMultiplier}x `;
    const jpPrefix = yakumanMultiplier === 1 ? '' : `${yakumanMultiplier}倍`;
    tier = `${prefix}Yakuman`;
    tierJp = `${jpPrefix}役満`;
  } else {
    const cleanHan = Math.max(1, Math.floor(han));
    const cleanFu = Math.max(20, Math.floor(fu));

    if (cleanHan >= 13 && rules.kazoeYakuman) {
      basic = 8000;
      tier = 'Kazoe Yakuman';
      tierJp = '数え役満';
    } else if (cleanHan >= 11) {
      basic = 6000;
      tier = 'Sanbaiman';
      tierJp = '三倍満';
    } else if (cleanHan >= 8) {
      basic = 4000;
      tier = 'Baiman';
      tierJp = '倍満';
    } else if (cleanHan >= 6) {
      basic = 3000;
      tier = 'Haneman';
      tierJp = '跳満';
    } else if (cleanHan === 5) {
      basic = 2000;
      tier = 'Mangan';
      tierJp = '満貫';
    } else {
      const rawBasic = cleanFu * Math.pow(2, cleanHan + 2);
      if (rawBasic >= 2000) {
        basic = 2000;
        tier = 'Mangan';
        tierJp = '満貫';
      } else if (rules.kiriageMangan && rawBasic === 1920) {
        // 4 han 30 fu or 3 han 60 fu
        basic = 2000;
        tier = 'Mangan';
        tierJp = '切上満貫';
        isKiriage = true;
      } else {
        basic = rawBasic;
        tier = `${cleanHan} Han ${cleanFu} Fu`;
        tierJp = `${cleanHan}飜${cleanFu}符`;
      }
    }
  }

  if (winType === 'ron') {
    const points = isDealer ? ceil100(basic * 6) : ceil100(basic * 4);
    return {
      basic,
      tier,
      tierJp,
      isKiriage,
      winType: 'ron',
      isDealer,
      ronPay: points,
      totalBase: points,
      display: `${points.toLocaleString()}`,
    };
  }

  // Tsumo
  if (isDealer) {
    const allPay = ceil100(basic * 2);
    return {
      basic,
      tier,
      tierJp,
      isKiriage,
      winType: 'tsumo',
      isDealer: true,
      tsumoAllPay: allPay,
      totalBase: allPay * 3,
      display: `${allPay.toLocaleString()} all`,
    };
  }

  const dealerPay = ceil100(basic * 2);
  const nonDealerPay = ceil100(basic);
  return {
    basic,
    tier,
    tierJp,
    isKiriage,
    winType: 'tsumo',
    isDealer: false,
    tsumoDealerPay: dealerPay,
    tsumoNonDealerPay: nonDealerPay,
    totalBase: dealerPay + nonDealerPay * 2,
    display: `${nonDealerPay.toLocaleString()} / ${dealerPay.toLocaleString()}`,
  };
}

/**
 * Compute full score deltas for a Tsumo win including honba, kyoutaku (riichi sticks),
 * and optional Pao (責任払い / Sekininbarai) on Yakuman hands.
 *
 * Pao Tsumo rule (standard Japanese / M-League / Tenhou):
 * - The Pao player pays 100% of the Pao Yakuman value AND 100% of the Honba bonus alone.
 * - If a multi-Yakuman hand has additional non-Pao Yakuman (paoAllYakuman=false),
 *   those remaining Yakuman split normally across all 3 opponents.
 */
export function calculateTsumoTransfer({
  winnerSeat,
  dealerSeat,
  han,
  fu,
  yakumanMultiplier = 0,
  paoSeat = null,
  paoAllYakuman = true,
  honba = 0,
  kyoutaku = 0,
  rules = DEFAULT_RULES,
}) {
  const isDealer = winnerSeat === dealerSeat;
  const hand = calculateHandScore({
    han,
    fu,
    yakumanMultiplier,
    isDealer,
    winType: 'tsumo',
    rules,
  });

  const hasPao =
    yakumanMultiplier > 0 &&
    paoSeat !== null &&
    paoSeat !== undefined &&
    paoSeat >= 0 &&
    paoSeat <= 3 &&
    paoSeat !== winnerSeat;

  const honbaTotal = honba * rules.honbaValue;
  const honbaPerPlayer = Math.round(honbaTotal / 3);
  const deltas = [0, 0, 0, 0];
  let totalReceived = 0;

  if (hasPao) {
    const paoMult = paoAllYakuman ? yakumanMultiplier : 1;
    const nonPaoMult = Math.max(0, yakumanMultiplier - paoMult);
    const paoFullPay = 8000 * paoMult * (isDealer ? 6 : 4);

    // Pao player bears full Pao Yakuman + entire Honba bonus
    const paoDirect = paoFullPay + honbaTotal;
    deltas[paoSeat] -= paoDirect;
    totalReceived += paoDirect;

    // Any extra non-Pao Yakuman splits normally across all 3 opponents
    if (nonPaoMult > 0) {
      const extraBasic = 8000 * nonPaoMult;
      for (let seat = 0; seat < 4; seat++) {
        if (seat === winnerSeat) continue;
        const extraPay = isDealer
          ? ceil100(extraBasic * 2)
          : seat === dealerSeat
          ? ceil100(extraBasic * 2)
          : ceil100(extraBasic);
        deltas[seat] -= extraPay;
        totalReceived += extraPay;
      }
    }
  } else {
    for (let seat = 0; seat < 4; seat++) {
      if (seat === winnerSeat) continue;
      let payment = 0;
      if (isDealer) {
        payment = hand.tsumoAllPay + honbaPerPlayer;
      } else {
        payment = (seat === dealerSeat ? hand.tsumoDealerPay : hand.tsumoNonDealerPay) + honbaPerPlayer;
      }
      deltas[seat] = -payment;
      totalReceived += payment;
    }
  }

  const riichiBonus = kyoutaku * 1000;
  deltas[winnerSeat] = totalReceived + riichiBonus;

  return {
    deltas,
    hand,
    honbaTotal: hasPao ? honbaTotal : honbaPerPlayer * 3,
    honbaPerPlayer: hasPao ? 0 : honbaPerPlayer,
    riichiBonus,
    dealerRenchan: isDealer,
    paoSeat: hasPao ? paoSeat : null,
    paoAllYakuman: hasPao ? paoAllYakuman : false,
  };
}

/**
 * Compute full score deltas for Single, Double, or Triple Ron.
 * Under standard Japanese / M-League rules, the winner closest counter-clockwise
 * from the discarder (atamahane priority) receives all kyoutaku (riichi sticks)
 * and the honba bonus.
 *
 * Pao Ron rule (責任払い / 折半払い):
 * - If paoSeat === loserSeat, discarder pays the full Yakuman + honba as usual.
 * - If paoSeat !== loserSeat, the Pao Yakuman is split 50/50 between discarder and paoSeat;
 *   the discarder still pays 100% of Honba and any non-Pao extra Yakuman.
 *
 * @param {object} params
 * @param {number} params.loserSeat - Discarder seat (0..3)
 * @param {number} params.dealerSeat - Current dealer seat (0..3)
 * @param {Array<{seat:number, han:number, fu:number, yakumanMultiplier?:number, paoSeat?:number|null, paoAllYakuman?:boolean}>} params.winners
 * @param {number} [params.honba=0]
 * @param {number} [params.kyoutaku=0]
 * @param {object} [params.rules=DEFAULT_RULES]
 */
export function calculateRonTransfer({
  loserSeat,
  dealerSeat,
  winners,
  honba = 0,
  kyoutaku = 0,
  rules = DEFAULT_RULES,
}) {
  if (!winners || winners.length === 0) {
    throw new Error('At least one winner is required for Ron.');
  }

  // Sort winners counter-clockwise starting from loserSeat (closest = priority)
  const ordered = [...winners]
    .filter((w) => w.seat !== loserSeat)
    .sort((a, b) => ccwDistance(loserSeat, a.seat) - ccwDistance(loserSeat, b.seat));

  if (ordered.length === 0) {
    throw new Error('Winner cannot be the same seat as the discarder.');
  }

  const effectiveWinners = rules.multiRon ? ordered : [ordered[0]];
  const priorityWinnerSeat = effectiveWinners[0].seat;
  const honbaBonus = honba * rules.honbaValue;
  const riichiBonus = kyoutaku * 1000;

  const deltas = [0, 0, 0, 0];
  const breakdown = [];
  let totalLoserPay = 0;
  let totalPaoSplitPay = 0;

  for (const w of effectiveWinners) {
    const isDealer = w.seat === dealerSeat;
    const isPriority = w.seat === priorityWinnerSeat;
    const yakMult = w.yakumanMultiplier || 0;
    const hand = calculateHandScore({
      han: w.han,
      fu: w.fu,
      yakumanMultiplier: yakMult,
      isDealer,
      winType: 'ron',
      rules,
    });

    const winnerHonba = isPriority ? honbaBonus : 0;
    const winnerRiichi = isPriority ? riichiBonus : 0;

    const validPaoSeat =
      yakMult > 0 &&
      w.paoSeat !== null &&
      w.paoSeat !== undefined &&
      w.paoSeat >= 0 &&
      w.paoSeat <= 3 &&
      w.paoSeat !== w.seat
        ? w.paoSeat
        : null;

    let paidByLoser = hand.ronPay + winnerHonba;
    let paidByPao = 0;

    if (validPaoSeat !== null && validPaoSeat !== loserSeat) {
      const paoAll = w.paoAllYakuman !== false;
      const paoMult = paoAll ? yakMult : 1;
      const paoYakumanPay = 8000 * paoMult * (isDealer ? 6 : 4);
      const halfPao = Math.round(paoYakumanPay / 2);
      paidByPao = halfPao;
      paidByLoser = hand.ronPay - halfPao + winnerHonba;
      deltas[validPaoSeat] -= paidByPao;
      totalPaoSplitPay += paidByPao;
    }

    deltas[w.seat] += paidByLoser + paidByPao + winnerRiichi;
    totalLoserPay += paidByLoser;

    breakdown.push({
      seat: w.seat,
      isDealer,
      isPriority,
      hand,
      honbaBonus: winnerHonba,
      riichiBonus: winnerRiichi,
      paoSeat: validPaoSeat,
      paidByLoser,
      paidByPao,
      totalGain: paidByLoser + paidByPao + winnerRiichi,
    });
  }

  deltas[loserSeat] -= totalLoserPay;
  const dealerRenchan = effectiveWinners.some((w) => w.seat === dealerSeat);

  return {
    deltas,
    breakdown,
    priorityWinnerSeat,
    totalLoserPay,
    totalPaoSplitPay,
    honbaBonus,
    riichiBonus,
    dealerRenchan,
    winnerCount: effectiveWinners.length,
  };
}

/**
 * Exhaustive Draw (Ryuukyoku) Tenpai/Noten payouts.
 * @param {number[]} tenpaiSeats - Array of seat indices (0..3) that are Tenpai
 * @param {number} dealerSeat - Current dealer seat
 */
export function calculateRyuukyokuTransfer(tenpaiSeats, dealerSeat) {
  const unique = [...new Set(tenpaiSeats)].filter((s) => s >= 0 && s <= 3);
  const count = unique.length;
  const deltas = [0, 0, 0, 0];

  if (count === 1) {
    for (let s = 0; s < 4; s++) {
      deltas[s] = unique.includes(s) ? 3000 : -1000;
    }
  } else if (count === 2) {
    for (let s = 0; s < 4; s++) {
      deltas[s] = unique.includes(s) ? 1500 : -1500;
    }
  } else if (count === 3) {
    for (let s = 0; s < 4; s++) {
      deltas[s] = unique.includes(s) ? 1000 : -3000;
    }
  }

  return {
    deltas,
    tenpaiSeats: unique,
    dealerRenchan: unique.includes(dealerSeat),
  };
}

/**
 * Wall-breaking computation from 2d6 dice roll and current dealerSeat.
 * Counts counter-clockwise starting from Dealer = 1:
 *   5, 9        -> Dealer (offset 0)
 *   2, 6, 10    -> Shimocha / Right of Dealer (offset 1)
 *   3, 7, 11    -> Toimen / Across from Dealer (offset 2)
 *   4, 8, 12    -> Kamicha / Left of Dealer (offset 3)
 * Then count `sum` stacks from the RIGHT of that player's wall (17 stacks total).
 */
export function calculateWallBreak(d1, d2, dealerSeat) {
  const sum = d1 + d2;
  const wallOffset = (sum - 1) % 4;
  const wallSeat = (dealerSeat + wallOffset) % 4;
  const wallWindIndex = wallOffset; // Since dealer is always East (0), offset IS the wall owner's wind!
  const wallWind = WINDS[wallWindIndex];
  const stacksFromRight = sum;
  const stacksFromLeft = 17 - sum;

  const relationLabels = ['Dealer (Self)', 'Right of Dealer', 'Across from Dealer', 'Left of Dealer'];

  return {
    d1,
    d2,
    sum,
    wallSeat,
    wallPosition: SEAT_POSITIONS[wallSeat],
    wallWindIndex,
    wallWind,
    relationLabel: relationLabels[wallOffset],
    stacksFromRight,
    stacksFromLeft,
  };
}

/**
 * End-of-game Uma / Oka final settlement calculation.
 *
 * @param {object} params
 * @param {Array<{seat:number, name:string, score:number}>} params.players
 * @param {number} params.initialEastSeat
 * @param {number} [params.kyoutaku=0] - Leftover riichi sticks on table
 * @param {boolean} [params.awardKyoutakuToFirst=true]
 * @param {object} [params.rules=DEFAULT_RULES]
 */
export function calculateSettlement({
  players,
  initialEastSeat = 0,
  kyoutaku = 0,
  awardKyoutakuToFirst = true,
  rules = DEFAULT_RULES,
}) {
  const uma = rules.uma || [30, 10, -10, -30];
  const okaTotalPts = (4 * (rules.returnPoints - rules.startPoints)) / 1000;

  // Sort by raw score descending, tie-broken by starting seat order from initialEastSeat
  const sorted = players
    .map((p) => ({
      ...p,
      seatOrder: ccwDistance(initialEastSeat, p.seat),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.seatOrder - b.seatOrder;
    });

  // Optionally add leftover riichi sticks to 1st place (standard Japanese / M-League rule)
  const kyoutakuBonusPts = awardKyoutakuToFirst ? kyoutaku * 1000 : 0;
  const adjusted = sorted.map((p, idx) => ({
    ...p,
    kyoutakuAdded: idx === 0 ? kyoutakuBonusPts : 0,
    effectiveScore: p.score + (idx === 0 ? kyoutakuBonusPts : 0),
  }));

  // Compute Uma + Oka (either strict seat-order tie-break or split Uma/Oka on equal raw scores)
  const results = adjusted.map((p, idx) => ({
    seat: p.seat,
    name: p.name,
    rawScore: p.score,
    kyoutakuAdded: p.kyoutakuAdded,
    effectiveScore: p.effectiveScore,
    rank: idx + 1,
    uma: uma[idx] ?? 0,
    oka: idx === 0 ? okaTotalPts : 0,
  }));

  if (rules.tieBreak === 'split') {
    // Group players with identical rawScore (before kyoutaku) and split Uma + Oka evenly
    let i = 0;
    while (i < results.length) {
      let j = i + 1;
      while (j < results.length && results[j].rawScore === results[i].rawScore) {
        j++;
      }
      if (j - i > 1) {
        let sumUma = 0;
        let sumOka = 0;
        let sumKyoutaku = 0;
        for (let k = i; k < j; k++) {
          sumUma += results[k].uma;
          sumOka += results[k].oka;
          sumKyoutaku += results[k].kyoutakuAdded;
        }
        const count = j - i;
        for (let k = i; k < j; k++) {
          results[k].rank = i + 1;
          results[k].uma = sumUma / count;
          results[k].oka = sumOka / count;
          results[k].kyoutakuAdded = sumKyoutaku / count;
          results[k].effectiveScore = results[k].rawScore + results[k].kyoutakuAdded;
        }
      }
      i = j;
    }
  }

  for (const r of results) {
    const rawDelta = (r.effectiveScore - rules.returnPoints) / 1000;
    r.rawDelta = Math.round(rawDelta * 10) / 10;
    r.finalPoints = Math.round((rawDelta + r.uma + r.oka) * 10) / 10;
  }

  const checkSum = Math.round(results.reduce((acc, r) => acc + r.finalPoints, 0) * 10) / 10;
  const totalTablePoints = results.reduce((acc, r) => acc + r.effectiveScore, 0);

  return {
    results,
    checkSum,
    totalTablePoints,
    expectedTotalPoints: rules.startPoints * 4,
    okaTotalPts,
  };
}
