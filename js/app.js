// Riichi Digital Compass — UI Controller & Interaction Layer

import {
  UMA_PRESETS,
  WINDS,
  calculateRonTransfer,
  calculateRyuukyokuTransfer,
  calculateSettlement,
  calculateTsumoTransfer,
  ccwDistance,
  getRoundInfo,
  getSeatWindIndex,
  getValidFuForHand,
} from './scoring.js';
import {
  adjustHonba,
  applyAbortiveDraw,
  applyChombo,
  applyExhaustiveDraw,
  applyManualEdit,
  applyRon,
  applyTsumo,
  clearDiceIndicator,
  createInitialState,
  evaluateGameStatus,
  getDealerSeat,
  loadStateFromStorage,
  rollDiceForWall,
  saveStateToStorage,
  toggleRiichi,
  undoLastAction,
  updateRules,
} from './state.js';
import {
  buildExportBundle,
  buildGameArchiveRecord,
  computePlayerStats,
  deleteArchiveRecord,
  loadArchive,
  mergeArchiveImport,
  requestPersistentStorage,
  saveArchive,
  upsertArchiveRecord,
} from './archive.js';
import { device } from './audio.js';

// ============================================================================
// App State & Ephemeral UI State
// ============================================================================

let state = loadStateFromStorage() || createInitialState();
let archive = loadArchive();
let storagePersisted = false;
let diffRefSeat = null; // null = normal scores, 0..3 = AMOS diff view relative to seat
let diffAutoExitTimer = null;
let diceRolling = false;
let toastTimer = null;
let modalRotationDeg = 0;

// Cached DOM references
const dom = {
  seatPanels: [0, 1, 2, 3].map((i) => document.getElementById(`seat-${i}`)),
  roundDisplay: document.getElementById('round-display'),
  roundJp: document.getElementById('round-jp'),
  roundEn: document.getElementById('round-en'),
  honbaValue: document.getElementById('honba-value'),
  btnHonbaMinus: document.getElementById('btn-honba-minus'),
  btnHonbaPlus: document.getElementById('btn-honba-plus'),
  kyoutakuPill: document.getElementById('kyoutaku-pill'),
  kyoutakuValue: document.getElementById('kyoutaku-value'),
  kyoutakuPts: document.getElementById('kyoutaku-pts'),
  btnRollDice: document.getElementById('btn-roll-dice'),
  dicePair: document.getElementById('dice-pair'),
  die1: document.getElementById('die-1'),
  die2: document.getElementById('die-2'),
  diceCaption: document.getElementById('dice-caption'),
  wallPointerRing: document.getElementById('wall-pointer-ring'),
  wallPointerArrow: document.getElementById('wall-pointer-arrow'),
  btnDraw: document.getElementById('btn-draw'),
  btnDiff: document.getElementById('btn-diff'),
  btnSettleQuick: document.getElementById('btn-settle-quick'),
  btnMenu: document.getElementById('btn-menu'),
  btnLog: document.getElementById('btn-log'),
  btnUndo: document.getElementById('btn-undo'),
  undoCount: document.getElementById('undo-count'),
  btnSound: document.getElementById('btn-sound'),
  iconSound: document.getElementById('icon-sound'),
  btnWakeLock: document.getElementById('btn-wakelock'),
  iconWakeLock: document.getElementById('icon-wakelock'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  toast: document.getElementById('toast'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalShell: document.getElementById('modal-shell'),
  modalTitle: document.getElementById('modal-title'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  modalBody: document.getElementById('modal-body'),
  modalFooter: document.getElementById('modal-footer'),
  btnModalRotate: document.getElementById('btn-modal-rotate'),
  btnModalClose: document.getElementById('btn-modal-close'),
};

const HAN_CHOICES = [
  { han: 1, label: '1', sub: '1飜' },
  { han: 2, label: '2', sub: '2飜' },
  { han: 3, label: '3', sub: '3飜' },
  { han: 4, label: '4', sub: '4飜' },
  { han: 5, label: '5', sub: 'Mangan' },
  { han: 6, label: '6–7', sub: 'Haneman' },
  { han: 8, label: '8–10', sub: 'Baiman' },
  { han: 11, label: '11–12', sub: 'Sanbaiman' },
  { han: 13, label: '13+', sub: 'Kazoe' },
];

const FU_CHOICES = [
  { fu: 20, label: '20', sub: 'Pinfu' },
  { fu: 25, label: '25', sub: 'Chiitoi' },
  { fu: 30, label: '30', sub: 'Std' },
  { fu: 40, label: '40', sub: '' },
  { fu: 50, label: '50', sub: '' },
  { fu: 60, label: '60', sub: '' },
  { fu: 70, label: '70', sub: '' },
  { fu: 80, label: '80', sub: '' },
  { fu: 90, label: '90', sub: '' },
  { fu: 100, label: '100', sub: '' },
  { fu: 110, label: '110', sub: '' },
];

// Pointer rotation angles for default UP-pointing arrow:
// 0=Bottom (180deg), 1=Right (90deg), 2=Top (0deg), 3=Left (270deg)
const WALL_ARROW_ANGLES = [180, 90, 0, 270];

// ============================================================================
// Japanese Mahjong Die SVG Renderer (authentic red 1 & 4 pips!)
// ============================================================================

const PIP_COORDS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

function renderDieSvg(face) {
  const value = Math.min(6, Math.max(1, face || 1));
  const isRed = value === 1 || value === 4;
  const radius = value === 1 ? 15.5 : 9.2;
  const fill = isRed ? '#dc2626' : '#0f172a';
  const pips = PIP_COORDS[value]
    .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${fill}" />`)
    .join('');

  return `
    <svg class="die-svg" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="dieBg-${value}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="65%" stop-color="#f1f5f9"/>
          <stop offset="100%" stop-color="#cbd5e1"/>
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="92" height="92" rx="20" fill="url(#dieBg-${value})" stroke="#94a3b8" stroke-width="3"/>
      <rect x="8" y="8" width="84" height="84" rx="16" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="2"/>
      ${pips}
    </svg>
  `;
}

// ============================================================================
// Utilities & Persistence
// ============================================================================

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatSigned(num) {
  if (num > 0) return `+${num.toLocaleString()}`;
  if (num < 0) return num.toLocaleString();
  return '±0';
}

function formatSignedFloat(num) {
  const fixed = Math.abs(num).toFixed(1);
  if (num > 0) return `+${fixed}`;
  if (num < 0) return `-${fixed}`;
  return '0.0';
}

function showToast(msg, durationMs = 2400) {
  dom.toast.textContent = msg;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, durationMs);
}

function commitState(nextState, { checkEnd = false } = {}) {
  state = nextState;
  saveStateToStorage(state);
  renderCompass();

  if (checkEnd) {
    const status = evaluateGameStatus(state);
    if (status.shouldPromptSettlement && !state.gameEndedPromptShown) {
      state = { ...state, gameEndedPromptShown: true };
      saveStateToStorage(state);
      setTimeout(() => openSettlementModal({ autoReason: status.reason }), 450);
    }
  }
}

function getSeatRankings() {
  const sorted = [...state.players]
    .map((p) => ({ seat: p.seat, score: p.score, order: ccwDistance(state.initialEastSeat, p.seat) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.order - b.order));
  const ranks = [1, 2, 3, 4];
  sorted.forEach((entry, idx) => {
    ranks[entry.seat] = idx + 1;
  });
  return ranks;
}

// ============================================================================
// Compass Rendering
// ============================================================================

function renderWallStacksHtml(stacksFromRight) {
  const leftCount = 17 - stacksFromRight;
  let html = '<div class="wall-stacks" aria-hidden="true">';
  for (let i = 0; i < leftCount; i++) {
    html += '<span class="wall-stack-tile"></span>';
  }
  html += '<span class="wall-break-gap">◄</span>';
  for (let i = 0; i < stacksFromRight; i++) {
    html += '<span class="wall-stack-tile dead-side"></span>';
  }
  html += '</div>';
  return html;
}

function renderCompass() {
  const dealerSeat = getDealerSeat(state);
  const roundInfo = getRoundInfo(state.roundIndex);
  const ranks = getSeatRankings();
  const dice = state.lastDice;

  // Center round readout
  dom.roundJp.textContent = roundInfo.jpLabel;
  dom.roundEn.textContent = roundInfo.enLabel.toUpperCase();

  // Honba & Kyoutaku
  dom.honbaValue.textContent = String(state.honba);
  dom.kyoutakuValue.textContent = String(state.kyoutaku);
  dom.kyoutakuPts.textContent = state.kyoutaku > 0 ? `+${(state.kyoutaku * 1000).toLocaleString()}` : '0';
  dom.kyoutakuPill.classList.toggle('has-pot', state.kyoutaku > 0);

  // Dice display & Wall-Break Compass Arrow
  if (dice) {
    dom.die1.innerHTML = renderDieSvg(dice.d1);
    dom.die2.innerHTML = renderDieSvg(dice.d2);
    dom.btnRollDice.classList.add('has-roll');
    dom.diceCaption.innerHTML = `
      <span class="dice-primary">SUM ${dice.sum} • ${dice.wallWind.kanji} ${dice.wallWind.label.toUpperCase()}</span>
      <span class="dice-sub">Break ${dice.stacksFromRight} from RIGHT (${dice.stacksFromLeft} L)</span>
    `;
    dom.wallPointerRing.classList.add('visible');
    dom.wallPointerArrow.style.transform = `rotate(${WALL_ARROW_ANGLES[dice.wallSeat]}deg)`;
  } else {
    dom.die1.innerHTML = renderDieSvg(1);
    dom.die2.innerHTML = renderDieSvg(4);
    dom.btnRollDice.classList.remove('has-roll');
    dom.diceCaption.innerHTML = `
      <span class="dice-primary">ROLL DICE</span>
      <span class="dice-sub">Break wall • 2d6</span>
    `;
    dom.wallPointerRing.classList.remove('visible');
  }

  // Diff toggle state
  dom.btnDiff.classList.toggle('active', diffRefSeat !== null);
  dom.btnDiff.setAttribute('aria-pressed', String(diffRefSeat !== null));

  // Undo button
  const undoLen = state.undoStack.length;
  dom.btnUndo.disabled = undoLen === 0;
  dom.undoCount.hidden = undoLen === 0;
  dom.undoCount.textContent = String(undoLen);

  // Render all 4 player trays
  for (let seat = 0; seat < 4; seat++) {
    const panel = dom.seatPanels[seat];
    const player = state.players[seat];
    const windIdx = getSeatWindIndex(seat, dealerSeat);
    const wind = WINDS[windIdx];
    const isDealer = seat === dealerSeat;
    const isWallTarget = Boolean(dice && dice.wallSeat === seat);
    const delta = state.lastDeltas ? state.lastDeltas[seat] : 0;

    panel.classList.toggle('is-dealer', isDealer);
    panel.classList.toggle('is-riichi', player.riichi);
    panel.classList.toggle('is-wall-target', isWallTarget);

    // Top inner strip priority: Wall Break Guide > Riichi Stick > Dealer/Idle
    let innerStripHtml = '';
    if (isWallTarget && !player.riichi) {
      innerStripHtml = `
        <div class="wall-guide">
          <div class="wall-guide-header">
            <span>◄ DEAL • BREAK ${dice.stacksFromRight} FROM RIGHT</span>
            <button type="button" class="wall-guide-dismiss" data-action="dismiss-wall" aria-label="Dismiss wall guide">✕</button>
          </div>
          ${renderWallStacksHtml(dice.stacksFromRight)}
        </div>
      `;
    } else if (player.riichi) {
      innerStripHtml = `
        <button type="button" class="riichi-bar" data-action="riichi" data-seat="${seat}" title="Tap to cancel Riichi">
          <span class="riichi-bar-label">RIICHI</span>
          <span class="riichi-bar-cancel">×</span>
        </button>
      `;
    } else if (isDealer) {
      innerStripHtml = `<div class="seat-inner-idle"><span class="dealer-pill">DEALER • 親</span></div>`;
    } else {
      innerStripHtml = `<div class="seat-inner-idle"><span>${wind.label.toUpperCase()} SEAT</span></div>`;
    }

    // Score vs AMOS Diff View
    let scoreText = player.score.toLocaleString();
    let scoreClass = player.score < 0 ? 'is-negative' : '';
    let sublineHtml = `<span class="seat-rank-dot">#${ranks[seat]}</span><span>${escapeHtml(player.name)}</span>`;
    let isDiffRef = false;

    if (diffRefSeat !== null) {
      const refScore = state.players[diffRefSeat].score;
      if (seat === diffRefSeat) {
        isDiffRef = true;
        scoreText = player.score.toLocaleString();
        scoreClass = 'diff-zero';
        sublineHtml = `<span class="seat-rank-dot">REF</span><span>${escapeHtml(player.name)}</span>`;
      } else {
        const diff = player.score - refScore;
        scoreText = formatSigned(diff);
        scoreClass = diff > 0 ? 'diff-pos' : diff < 0 ? 'diff-neg' : 'diff-zero';
        sublineHtml = `<span>${player.score.toLocaleString()}</span><span>• ${escapeHtml(player.name)}</span>`;
      }
    }

    const deltaHtml =
      delta && delta !== 0
        ? `<span class="delta-pill ${delta > 0 ? 'pos' : 'neg'}">${formatSigned(delta)}</span>`
        : '';

    panel.innerHTML = `
      <div class="seat-inner-strip">${innerStripHtml}</div>
      <div class="seat-mid-row">
        <div class="wind-badge">
          <span class="wind-kanji">${wind.kanji}</span>
          <span class="wind-en">${wind.key}</span>
        </div>
        <div class="score-block ${isDiffRef ? 'is-diff-ref' : ''}" data-action="toggle-diff" data-seat="${seat}" role="button" tabindex="0" aria-label="${escapeHtml(player.name)} score ${player.score}">
          ${deltaHtml}
          <div class="score-digits ${scoreClass}">${scoreText}</div>
          <div class="score-subline">${sublineHtml}</div>
        </div>
        <button type="button" class="seat-edit-btn" data-action="edit-seat" data-seat="${seat}" title="Edit player or Chombo" aria-label="Edit ${escapeHtml(player.name)}">✎</button>
      </div>
      <div class="seat-actions">
        <button type="button" class="seat-action-btn btn-riichi ${player.riichi ? 'active' : ''}" data-action="riichi" data-seat="${seat}">
          <span>${player.riichi ? 'RIICHI ✓' : 'RIICHI'}</span>
          <small>立直</small>
        </button>
        <button type="button" class="seat-action-btn btn-ron" data-action="ron" data-seat="${seat}">
          <span>RON</span>
          <small>ロン</small>
        </button>
        <button type="button" class="seat-action-btn btn-tsumo" data-action="tsumo" data-seat="${seat}">
          <span>TSUMO</span>
          <small>ツモ</small>
        </button>
      </div>
    `;
  }

  // Device status icons
  dom.btnSound.classList.toggle('muted', device.muted);
  dom.iconSound.textContent = device.muted ? '🔇' : '🔊';
  dom.btnWakeLock.classList.toggle('active', device.wakeLockEnabled);
  dom.iconWakeLock.textContent = device.wakeLockEnabled ? '☀' : '☾';
}

// ============================================================================
// Modal Engine
// ============================================================================

function applyModalRotation(deg) {
  modalRotationDeg = ((deg % 360) + 360) % 360;
  dom.modalShell.classList.remove('rot-90', 'rot-180', 'rot-270');
  if (modalRotationDeg === 90) dom.modalShell.classList.add('rot-90');
  if (modalRotationDeg === 180) dom.modalShell.classList.add('rot-180');
  if (modalRotationDeg === 270) dom.modalShell.classList.add('rot-270');
}

function setModalHeader(title, subtitle = '') {
  dom.modalTitle.textContent = title;
  dom.modalSubtitle.textContent = subtitle;
  dom.modalSubtitle.hidden = !subtitle;
}

function openModal({ title, subtitle = '', bodyHtml = '', footerHtml = '', originSeat = null }) {
  setModalHeader(title, subtitle);
  dom.modalBody.innerHTML = bodyHtml;
  dom.modalFooter.innerHTML = footerHtml;

  if (state.rules.autoOrientModals && originSeat !== null) {
    // 0=Bottom(0°), 1=Right(270°), 2=Top(180°), 3=Left(90°)
    const seatRotations = [0, 270, 180, 90];
    applyModalRotation(seatRotations[originSeat]);
  } else {
    applyModalRotation(0);
  }

  dom.modalBackdrop.hidden = false;
}

function closeModal() {
  dom.modalBackdrop.hidden = true;
  dom.modalBody.innerHTML = '';
  dom.modalFooter.innerHTML = '';
}

// ============================================================================
// Interactive Action Handlers
// ============================================================================

function handleDiffToggle(seat) {
  device.playTap();
  clearTimeout(diffAutoExitTimer);
  if (diffRefSeat === seat) {
    diffRefSeat = null;
  } else {
    diffRefSeat = seat;
    diffAutoExitTimer = setTimeout(() => {
      diffRefSeat = null;
      renderCompass();
    }, 9000);
  }
  renderCompass();
}

function handleRiichiTap(seat) {
  const { state: next, action } = toggleRiichi(state, seat);
  if (action === 'insufficient_points') {
    device.vibrate([40, 40]);
    showToast(`${state.players[seat].name} needs ≥ 1,000 pts to call Riichi`);
    return;
  }
  if (action === 'declared') {
    device.playRiichi();
    showToast(`${state.players[seat].name} called Riichi! (-1,000)`);
  } else if (action === 'cancelled') {
    device.playTap();
    showToast(`${state.players[seat].name} Riichi cancelled (+1,000)`);
  }
  commitState(next);
}

function handleDiceRoll() {
  if (diceRolling) return;
  diceRolling = true;
  device.playDiceRoll();
  dom.dicePair.classList.add('rolling');

  let ticks = 0;
  const interval = setInterval(() => {
    const r1 = Math.floor(Math.random() * 6) + 1;
    const r2 = Math.floor(Math.random() * 6) + 1;
    dom.die1.innerHTML = renderDieSvg(r1);
    dom.die2.innerHTML = renderDieSvg(r2);
    ticks++;
    if (ticks >= 10) {
      clearInterval(interval);
      dom.dicePair.classList.remove('rolling');
      diceRolling = false;
      const next = rollDiceForWall(state);
      const d = next.lastDice;
      commitState(next);
      showToast(
        `Rolled ${d.d1} + ${d.d2} = ${d.sum} → Break ${d.wallWind.kanji} ${d.wallWind.label} wall (${d.stacksFromRight} from right)`,
        3400
      );
    }
  }, 60);
}

// ============================================================================
// Modal 1: Ron / Tsumo Score Calculator (with Multi-Ron & Yakuman)
// ============================================================================

function openWinModal(initialType, callerSeat) {
  device.playTap();
  const dealerSeat = getDealerSeat(state);
  const roundInfo = getRoundInfo(state.roundIndex);

  const form = {
    winType: initialType, // 'ron' | 'tsumo'
    loserSeat: initialType === 'ron' ? (callerSeat + 3) % 4 : null,
    // Map seat -> { han, fu, yakumanMultiplier, paoSeat, paoAllYakuman }
    winners: {
      [callerSeat]: { han: 2, fu: 30, yakumanMultiplier: 0, paoSeat: null, paoAllYakuman: true },
    },
    activeWinnerSeat: callerSeat,
  };

  function getSelectedWinnerSeats() {
    const seats = Object.keys(form.winners).map(Number);
    if (form.winType === 'ron' && form.loserSeat !== null) {
      return seats.sort((a, b) => ccwDistance(form.loserSeat, a) - ccwDistance(form.loserSeat, b));
    }
    return seats;
  }

  function ensureValidFu(handConfig) {
    if (handConfig.yakumanMultiplier > 0 || handConfig.han >= 5) return;
    const valid = getValidFuForHand(form.winType, handConfig.han);
    if (!valid.includes(handConfig.fu)) {
      handConfig.fu = valid.includes(30) ? 30 : valid[0];
    }
  }

  function renderWinModal() {
    const winnerSeats = getSelectedWinnerSeats();
    if (!form.winners[form.activeWinnerSeat]) {
      form.activeWinnerSeat = winnerSeats[0];
    }
    const activeHand = form.winners[form.activeWinnerSeat];
    ensureValidFu(activeHand);

    const isYakuman = activeHand.yakumanMultiplier > 0;
    const validFu = getValidFuForHand(form.winType, activeHand.han);
    const needsFu = !isYakuman && activeHand.han <= 4;

    // 1. Mode Switch
    const modeSwitchHtml = `
      <div class="segmented">
        <button type="button" class="seg-btn ${form.winType === 'ron' ? 'active' : ''}" data-win-mode="ron">RON (ロン)</button>
        <button type="button" class="seg-btn ${form.winType === 'tsumo' ? 'active' : ''}" data-win-mode="tsumo">TSUMO (ツモ)</button>
      </div>
    `;

    // 2. Seat Pickers
    let seatSectionHtml = '';
    if (form.winType === 'ron') {
      const winnerChips = [0, 1, 2, 3]
        .map((s) => {
          const p = state.players[s];
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          const selected = Boolean(form.winners[s]);
          const isLoser = s === form.loserSeat;
          const isPriority = selected && winnerSeats.length > 1 && winnerSeats[0] === s;
          return `
            <button type="button" class="seat-chip ${selected ? 'selected' : ''}" data-pick-winner="${s}" ${isLoser ? 'disabled' : ''}>
              <span class="chip-wind">${w.kanji}</span>
              <span class="chip-name">${escapeHtml(p.name)}</span>
              ${isPriority ? '<span class="chip-tag">★ POT</span>' : ''}
            </button>
          `;
        })
        .join('');

      const loserChips = [0, 1, 2, 3]
        .map((s) => {
          const p = state.players[s];
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          const isWinner = Boolean(form.winners[s]);
          const isLoser = s === form.loserSeat;
          return `
            <button type="button" class="seat-chip ${isLoser ? 'selected-loser' : ''}" data-pick-loser="${s}" ${isWinner ? 'disabled' : ''}>
              <span class="chip-wind">${w.kanji}</span>
              <span class="chip-name">${escapeHtml(p.name)}</span>
              ${isLoser ? '<span class="chip-tag">DEALT IN</span>' : ''}
            </button>
          `;
        })
        .join('');

      seatSectionHtml = `
        <div>
          <div class="field-label">
            <span>Winner${state.rules.multiRon ? '(s) — tap multiple for Double/Triple Ron' : ''}</span>
            <span>${winnerSeats.length > 1 ? `${winnerSeats.length}× RON` : ''}</span>
          </div>
          <div class="seat-chip-grid">${winnerChips}</div>
        </div>
        <div>
          <div class="field-label"><span>Dealt In (Discarder / 放銃)</span></div>
          <div class="seat-chip-grid">${loserChips}</div>
        </div>
      `;
    } else {
      const winnerChips = [0, 1, 2, 3]
        .map((s) => {
          const p = state.players[s];
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          const selected = s === form.activeWinnerSeat;
          return `
            <button type="button" class="seat-chip ${selected ? 'selected' : ''}" data-pick-tsumo-winner="${s}">
              <span class="chip-wind">${w.kanji}</span>
              <span class="chip-name">${escapeHtml(p.name)}</span>
              ${s === dealerSeat ? '<span class="chip-tag">DEALER</span>' : ''}
            </button>
          `;
        })
        .join('');
      seatSectionHtml = `
        <div>
          <div class="field-label"><span>Tsumo Winner (和了)</span></div>
          <div class="seat-chip-grid">${winnerChips}</div>
        </div>
      `;
    }

    // Multi-Ron winner hand tabs
    let winnerTabsHtml = '';
    if (form.winType === 'ron' && winnerSeats.length > 1) {
      winnerTabsHtml = `
        <div class="winner-tabs">
          ${winnerSeats
            .map((s, idx) => {
              const p = state.players[s];
              const w = WINDS[getSeatWindIndex(s, dealerSeat)].kanji;
              const isAct = s === form.activeWinnerSeat;
              return `<button type="button" class="winner-tab ${isAct ? 'active' : ''}" data-focus-winner="${s}">
                ${idx === 0 ? '★ ' : ''}${w} ${escapeHtml(p.name)}
              </button>`;
            })
            .join('')}
        </div>
      `;
    }

    // Hand Type Toggle (Normal vs Yakuman)
    const handTypeHtml = `
      <div class="segmented">
        <button type="button" class="seg-btn ${!isYakuman ? 'active' : ''}" data-hand-kind="normal">Han + Fu (飜・符)</button>
        <button type="button" class="seg-btn ${isYakuman ? 'active' : ''}" data-hand-kind="yakuman">Yakuman (役満)</button>
      </div>
    `;

    // Han / Yakuman selector
    let valuePickerHtml = '';
    if (isYakuman) {
      if (activeHand.paoSeat === form.activeWinnerSeat) {
        activeHand.paoSeat = null;
      }
      const yBtns = [1, 2, 3, 4, 5, 6]
        .map(
          (m) => `
          <button type="button" class="calc-btn ${activeHand.yakumanMultiplier === m ? 'active' : ''}" data-yakuman="${m}">
            <span>${m === 1 ? '1×' : `${m}×`}</span>
            <small>${m === 1 ? 'Yakuman' : `${m}× Yakuman`}</small>
          </button>`
        )
        .join('');

      const otherSeats = [0, 1, 2, 3].filter((s) => s !== form.activeWinnerSeat);
      const paoChips = [
        `<button type="button" class="pao-chip ${activeHand.paoSeat === null ? 'active' : ''}" data-pao-seat="none">
          <strong>None</strong>
          <small>Normal</small>
        </button>`,
        ...otherSeats.map((s) => {
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          const isSel = activeHand.paoSeat === s;
          return `
            <button type="button" class="pao-chip ${isSel ? 'active' : ''}" data-pao-seat="${s}">
              <strong>${w.kanji}</strong>
              <small>${escapeHtml(state.players[s].name)}</small>
            </button>
          `;
        }),
      ].join('');

      const paoScopeHtml =
        activeHand.paoSeat !== null && activeHand.yakumanMultiplier >= 2
          ? `
            <div class="segmented" style="margin-top:6px;">
              <button type="button" class="seg-btn ${activeHand.paoAllYakuman ? 'active' : ''}" data-pao-scope="all">Pao: All ${activeHand.yakumanMultiplier}×</button>
              <button type="button" class="seg-btn ${!activeHand.paoAllYakuman ? 'active' : ''}" data-pao-scope="single">Pao: 1× Only</button>
            </div>
          `
          : '';

      const paoHint =
        form.winType === 'tsumo'
          ? '100% + Honba on Pao'
          : '50/50 split • Honba on discarder';

      valuePickerHtml = `
        <div>
          <div class="field-label"><span>Yakuman Multiplier</span></div>
          <div class="han-grid">${yBtns}</div>
        </div>
        <div>
          <div class="field-label">
            <span>Pao (責任払い)</span>
            <span>${paoHint}</span>
          </div>
          <div class="pao-grid">${paoChips}</div>
          ${paoScopeHtml}
        </div>
      `;
    } else {
      const hanBtns = HAN_CHOICES.map((c) => {
        const sub = c.han === 13 && !state.rules.kazoeYakuman ? 'Sanbaiman' : c.sub;
        return `
          <button type="button" class="calc-btn ${activeHand.han === c.han ? 'active' : ''}" data-han="${c.han}">
            <span>${c.label}</span>
            <small>${sub}</small>
          </button>
        `;
      }).join('');

      const fuBtns = FU_CHOICES.map((c) => {
        const allowed = validFu.includes(c.fu);
        return `
          <button type="button" class="calc-btn ${needsFu && activeHand.fu === c.fu ? 'active' : ''}" data-fu="${c.fu}" ${!allowed || !needsFu ? 'disabled' : ''}>
            <span>${c.label}</span>
            ${c.sub ? `<small>${c.sub}</small>` : ''}
          </button>
        `;
      }).join('');

      valuePickerHtml = `
        <div>
          <div class="field-label">
            <span>Han (飜)</span>
            <span>${state.rules.kiriageMangan ? 'Kiriage Mangan ON' : 'Classic Scoring'}</span>
          </div>
          <div class="han-grid">${hanBtns}</div>
        </div>
        <div ${needsFu ? '' : 'style="opacity:0.45;"'}>
          <div class="field-label">
            <span>Fu (符)</span>
            <span>${needsFu ? 'Select fu' : 'Limit hand — Fu not needed'}</span>
          </div>
          <div class="fu-grid">${fuBtns}</div>
        </div>
      `;
    }

    // Live Transfer Preview
    let previewHtml = '';
    let canSubmit = false;
    if (form.winType === 'tsumo') {
      canSubmit = true;
      const transfer = calculateTsumoTransfer({
        winnerSeat: form.activeWinnerSeat,
        dealerSeat,
        han: activeHand.han,
        fu: activeHand.fu,
        yakumanMultiplier: activeHand.yakumanMultiplier,
        paoSeat: activeHand.paoSeat,
        paoAllYakuman: activeHand.paoAllYakuman,
        honba: state.honba,
        kyoutaku: state.kyoutaku,
        rules: state.rules,
      });

      const deltaRows = [0, 1, 2, 3]
        .map((s) => {
          const d = transfer.deltas[s];
          const cls = d > 0 ? 'pos' : d < 0 ? 'neg' : 'zero';
          const w = WINDS[getSeatWindIndex(s, dealerSeat)].kanji;
          const paoTag = transfer.paoSeat === s ? ' [PAO]' : '';
          return `<div class="preview-delta-row"><span>${w} ${escapeHtml(state.players[s].name)}${paoTag}</span><span class="${cls}">${formatSigned(d)}</span></div>`;
        })
        .join('');

      const tsumoDisplay =
        transfer.paoSeat !== null
          ? `Pao: ${state.players[transfer.paoSeat].name}`
          : transfer.hand.display;

      previewHtml = `
        <div class="preview-card">
          <div class="preview-headline">
            <span class="preview-tier">${transfer.hand.tier}${transfer.hand.isKiriage ? ' (Kiriage)' : ''}</span>
            <span class="preview-points">${escapeHtml(tsumoDisplay)}</span>
          </div>
          <div class="preview-deltas">${deltaRows}</div>
          <div class="preview-note">
            <span>Honba +${transfer.honbaTotal.toLocaleString()} • Pot +${transfer.riichiBonus.toLocaleString()}</span>
            <span>${transfer.dealerRenchan ? 'Dealer Renchan (+1 Honba)' : 'Rotate Dealer'}</span>
          </div>
        </div>
      `;
    } else if (form.loserSeat !== null && winnerSeats.length > 0) {
      canSubmit = true;
      const transfer = calculateRonTransfer({
        loserSeat: form.loserSeat,
        dealerSeat,
        winners: winnerSeats.map((s) => ({ seat: s, ...form.winners[s] })),
        honba: state.honba,
        kyoutaku: state.kyoutaku,
        rules: state.rules,
      });

      const headlineLeft = transfer.breakdown
        .map((b) => `${WINDS[getSeatWindIndex(b.seat, dealerSeat)].kanji} ${b.hand.tier}`)
        .join(' + ');

      const paoSeatsInRon = new Set(
        transfer.breakdown.filter((b) => b.paoSeat !== null).map((b) => b.paoSeat)
      );

      const deltaRows = [0, 1, 2, 3]
        .map((s) => {
          const d = transfer.deltas[s];
          const cls = d > 0 ? 'pos' : d < 0 ? 'neg' : 'zero';
          const w = WINDS[getSeatWindIndex(s, dealerSeat)].kanji;
          const paoTag = paoSeatsInRon.has(s) ? ' [PAO]' : '';
          return `<div class="preview-delta-row"><span>${w} ${escapeHtml(state.players[s].name)}${paoTag}</span><span class="${cls}">${formatSigned(d)}</span></div>`;
        })
        .join('');

      const paoSummaryNote =
        transfer.totalPaoSplitPay > 0
          ? `50/50 Pao Split • Honba +${transfer.honbaBonus.toLocaleString()} • Pot +${transfer.riichiBonus.toLocaleString()}`
          : `Honba +${transfer.honbaBonus.toLocaleString()} • Pot +${transfer.riichiBonus.toLocaleString()}`;

      previewHtml = `
        <div class="preview-card ron-preview">
          <div class="preview-headline">
            <span class="preview-tier">${headlineLeft}</span>
            <span class="preview-points">-${(transfer.totalLoserPay + transfer.totalPaoSplitPay).toLocaleString()}</span>
          </div>
          <div class="preview-deltas">${deltaRows}</div>
          <div class="preview-note">
            <span>${paoSummaryNote}</span>
            <span>${transfer.dealerRenchan ? 'Dealer Renchan (+1 Honba)' : 'Rotate Dealer'}</span>
          </div>
        </div>
      `;
    } else {
      previewHtml = `<div class="warn-banner">Select both winner(s) and the player who dealt in.</div>`;
    }

    const subtitle = `${roundInfo.jpLabel} (${roundInfo.enLabel}) • ${state.honba} Honba • ${state.kyoutaku} Riichi Pot`;
    setModalHeader(form.winType === 'ron' ? 'Declare Ron (ロン)' : 'Declare Tsumo (ツモ)', subtitle);
    dom.modalBody.innerHTML = `
      ${modeSwitchHtml}
      ${seatSectionHtml}
      ${winnerTabsHtml}
      ${handTypeHtml}
      ${valuePickerHtml}
      ${previewHtml}
    `;
    dom.modalFooter.innerHTML = `
      <button type="button" class="btn" id="win-cancel">Cancel</button>
      <button type="button" class="btn ${form.winType === 'ron' ? 'btn-gold' : 'btn-primary'}" id="win-apply" ${canSubmit ? '' : 'disabled'}>
        Apply ${form.winType === 'ron' ? (winnerSeats.length > 1 ? `${winnerSeats.length}× Ron` : 'Ron') : 'Tsumo'}
      </button>
    `;

    // Bind interactive modal controls
    dom.modalBody.querySelectorAll('[data-win-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const nextMode = btn.dataset.winMode;
        if (nextMode === form.winType) return;
        form.winType = nextMode;
        if (nextMode === 'tsumo') {
          const singleSeat = form.activeWinnerSeat;
          const keepHand = form.winners[singleSeat] || {
            han: 2,
            fu: 30,
            yakumanMultiplier: 0,
            paoSeat: null,
            paoAllYakuman: true,
          };
          form.winners = { [singleSeat]: keepHand };
          form.loserSeat = null;
        } else {
          const singleSeat = form.activeWinnerSeat;
          form.loserSeat = (singleSeat + 3) % 4;
        }
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-pick-winner]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const s = Number(btn.dataset.pickWinner);
        if (s === form.loserSeat) return;
        if (form.winners[s]) {
          if (Object.keys(form.winners).length > 1) {
            delete form.winners[s];
            form.activeWinnerSeat = Number(Object.keys(form.winners)[0]);
          }
        } else {
          if (!state.rules.multiRon) {
            form.winners = {};
          }
          form.winners[s] = {
            han: 2,
            fu: 30,
            yakumanMultiplier: 0,
            paoSeat: null,
            paoAllYakuman: true,
          };
          form.activeWinnerSeat = s;
        }
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-pick-loser]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const s = Number(btn.dataset.pickLoser);
        if (form.winners[s]) return;
        form.loserSeat = s;
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-pick-tsumo-winner]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const s = Number(btn.dataset.pickTsumoWinner);
        const currentHand = form.winners[form.activeWinnerSeat] || {
          han: 2,
          fu: 30,
          yakumanMultiplier: 0,
          paoSeat: null,
          paoAllYakuman: true,
        };
        if (currentHand.paoSeat === s) currentHand.paoSeat = null;
        form.winners = { [s]: currentHand };
        form.activeWinnerSeat = s;
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-focus-winner]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        form.activeWinnerSeat = Number(btn.dataset.focusWinner);
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-hand-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const kind = btn.dataset.handKind;
        activeHand.yakumanMultiplier = kind === 'yakuman' ? 1 : 0;
        if (kind !== 'yakuman') activeHand.paoSeat = null;
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-yakuman]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        activeHand.yakumanMultiplier = Number(btn.dataset.yakuman);
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-pao-seat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const val = btn.dataset.paoSeat;
        activeHand.paoSeat = val === 'none' ? null : Number(val);
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-pao-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        activeHand.paoAllYakuman = btn.dataset.paoScope === 'all';
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-han]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        activeHand.han = Number(btn.dataset.han);
        activeHand.yakumanMultiplier = 0;
        ensureValidFu(activeHand);
        renderWinModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-fu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        activeHand.fu = Number(btn.dataset.fu);
        renderWinModal();
      });
    });

    dom.modalFooter.querySelector('#win-cancel').addEventListener('click', closeModal);
    dom.modalFooter.querySelector('#win-apply').addEventListener('click', () => {
      diffRefSeat = null;
      if (form.winType === 'tsumo') {
        const res = applyTsumo(state, {
          winnerSeat: form.activeWinnerSeat,
          han: activeHand.han,
          fu: activeHand.fu,
          yakumanMultiplier: activeHand.yakumanMultiplier,
          paoSeat: activeHand.paoSeat,
          paoAllYakuman: activeHand.paoAllYakuman,
        });
        const isBig = activeHand.yakumanMultiplier > 0 || activeHand.han >= 5;
        device.playWin(isBig);
        closeModal();
        commitState(res.state, { checkEnd: true });
        showToast(`${state.players[form.activeWinnerSeat].name} Tsumo — ${res.transfer.hand.tier}!`);
      } else {
        const winnersArr = getSelectedWinnerSeats().map((s) => ({ seat: s, ...form.winners[s] }));
        const res = applyRon(state, {
          loserSeat: form.loserSeat,
          winners: winnersArr,
        });
        const isBig = winnersArr.some((w) => w.yakumanMultiplier > 0 || w.han >= 5);
        device.playWin(isBig);
        closeModal();
        commitState(res.state, { checkEnd: true });
        showToast(
          res.transfer.winnerCount > 1
            ? `${res.transfer.winnerCount}× Ron applied!`
            : res.transfer.totalPaoSplitPay > 0
            ? `Ron + Pao 50/50 split applied!`
            : `Ron applied (-${res.transfer.totalLoserPay.toLocaleString()})`
        );
      }
    });
  }

  openModal({ title: '', originSeat: callerSeat });
  renderWinModal();
}

// ============================================================================
// Modal 2: Exhaustive Draw (Ryuukyoku) & Abortive Draw
// ============================================================================

function openDrawModal() {
  device.playTap();
  const dealerSeat = getDealerSeat(state);
  const roundInfo = getRoundInfo(state.roundIndex);

  let mode = 'exhaustive'; // 'exhaustive' | 'abortive'
  // Auto-preselect players who called Riichi (guaranteed tenpai!)
  const tenpaiSet = new Set(state.players.filter((p) => p.riichi).map((p) => p.seat));
  let abortReason = 'Kyuushu Kyuuhai (9 Terminals)';

  function renderDrawModal() {
    const modeTabs = `
      <div class="segmented">
        <button type="button" class="seg-btn ${mode === 'exhaustive' ? 'active' : ''}" data-draw-mode="exhaustive">Exhaustive (流局)</button>
        <button type="button" class="seg-btn ${mode === 'abortive' ? 'active' : ''}" data-draw-mode="abortive">Abortive (途中流局)</button>
      </div>
    `;

    let contentHtml = '';
    if (mode === 'exhaustive') {
      const chips = [0, 1, 2, 3]
        .map((s) => {
          const p = state.players[s];
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          const isTenpai = tenpaiSet.has(s);
          return `
            <button type="button" class="seat-chip ${isTenpai ? 'selected' : ''}" data-tenpai-seat="${s}">
              <span class="chip-wind">${w.kanji}</span>
              <span class="chip-name">${escapeHtml(p.name)}</span>
              <span class="chip-tag">${isTenpai ? 'TENPAI' : 'NOTEN'}</span>
            </button>
          `;
        })
        .join('');

      const transfer = calculateRyuukyokuTransfer([...tenpaiSet], dealerSeat);
      const deltaRows = [0, 1, 2, 3]
        .map((s) => {
          const d = transfer.deltas[s];
          const cls = d > 0 ? 'pos' : d < 0 ? 'neg' : 'zero';
          const w = WINDS[getSeatWindIndex(s, dealerSeat)].kanji;
          return `<div class="preview-delta-row"><span>${w} ${escapeHtml(state.players[s].name)}</span><span class="${cls}">${formatSigned(d)}</span></div>`;
        })
        .join('');

      contentHtml = `
        <div>
          <div class="field-label">
            <span>Select Tenpai Players (聴牌)</span>
            <span>${tenpaiSet.size} / 4 Tenpai</span>
          </div>
          <div class="seat-chip-grid">${chips}</div>
        </div>
        <div class="preview-card">
          <div class="preview-headline">
            <span class="preview-tier">${tenpaiSet.size === 0 ? 'All Noten' : tenpaiSet.size === 4 ? 'All Tenpai' : `${tenpaiSet.size} Tenpai Payout`}</span>
            <span class="preview-points">+1 Honba</span>
          </div>
          <div class="preview-deltas">${deltaRows}</div>
          <div class="preview-note">
            <span>${state.kyoutaku > 0 ? `${state.kyoutaku} Riichi stick(s) stay in pot` : 'No riichi sticks in pot'}</span>
            <span>${transfer.dealerRenchan ? 'Dealer Tenpai → Renchan' : 'Dealer Noten → Rotate'}</span>
          </div>
        </div>
      `;
    } else {
      const reasons = [
        'Kyuushu Kyuuhai (9 Terminals)',
        'Suufon Renda (4 Same Winds)',
        'Suucha Riichi (4 Riichis)',
        'Suukaikan (4 Kans)',
        'Sanchahou (Triple Ron Abort)',
      ];
      contentHtml = `
        <div>
          <div class="field-label"><span>Abortive Draw Reason</span></div>
          <div style="display:flex;flex-direction:column;gap:7px;">
            ${reasons
              .map(
                (r) => `<button type="button" class="calc-btn ${abortReason === r ? 'active' : ''}" data-abort-reason="${escapeHtml(r)}" style="min-height:40px;font-size:13px;">${escapeHtml(r)}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="info-banner">
          No points are exchanged. Any Riichi sticks stay in the pot, Dealer retains seat (Renchan), and Honba increases by +1.
        </div>
      `;
    }

    setModalHeader('Round Draw (流局)', `${roundInfo.jpLabel} (${roundInfo.enLabel}) • ${state.honba} Honba`);
    dom.modalBody.innerHTML = `${modeTabs}${contentHtml}`;
    dom.modalFooter.innerHTML = `
      <button type="button" class="btn" id="draw-cancel">Cancel</button>
      <button type="button" class="btn btn-primary" id="draw-apply">
        ${mode === 'exhaustive' ? 'Apply Exhaustive Draw' : 'Apply Abortive Draw'}
      </button>
    `;

    dom.modalBody.querySelectorAll('[data-draw-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        mode = btn.dataset.drawMode;
        renderDrawModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-tenpai-seat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const s = Number(btn.dataset.tenpaiSeat);
        if (tenpaiSet.has(s)) tenpaiSet.delete(s);
        else tenpaiSet.add(s);
        renderDrawModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-abort-reason]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        abortReason = btn.dataset.abortReason;
        renderDrawModal();
      });
    });

    dom.modalFooter.querySelector('#draw-cancel').addEventListener('click', closeModal);
    dom.modalFooter.querySelector('#draw-apply').addEventListener('click', () => {
      diffRefSeat = null;
      device.playDraw();
      if (mode === 'exhaustive') {
        const res = applyExhaustiveDraw(state, [...tenpaiSet]);
        closeModal();
        commitState(res.state, { checkEnd: true });
        showToast(res.transfer.dealerRenchan ? 'Draw — Dealer Renchan (+1 Honba)' : 'Draw — Dealer Rotated (+1 Honba)');
      } else {
        const next = applyAbortiveDraw(state, abortReason);
        closeModal();
        commitState(next);
        showToast(`${abortReason} (+1 Honba)`);
      }
    });
  }

  openModal({ title: 'Round Draw' });
  renderDrawModal();
}

// ============================================================================
// Modal 3: Menu (New Game, Rules, Manual Edit & Chombo)
// ============================================================================

function openMenuModal(initialTab = 'newgame', focusSeat = null) {
  device.playTap();
  let tab = initialTab; // 'newgame' | 'rules' | 'edit' | 'chombo'

  // Draft values for New Game
  const ng = {
    names: state.players.map((p) => p.name),
    initialEastSeat: state.initialEastSeat,
    startPoints: state.rules.startPoints,
    returnPoints: state.rules.returnPoints,
    gameLength: state.rules.gameLength,
    umaKey:
      Object.entries(UMA_PRESETS).find(
        ([, v]) => JSON.stringify(v.values) === JSON.stringify(state.rules.uma)
      )?.[0] || '10-30',
  };

  // Draft values for Manual Edit
  const ed = {
    names: state.players.map((p) => p.name),
    scores: state.players.map((p) => p.score),
    roundIndex: state.roundIndex,
    honba: state.honba,
    kyoutaku: state.kyoutaku,
  };

  let chomboSeat = focusSeat !== null ? focusSeat : 0;
  let chomboMode = 'standard';

  function renderMenuModal() {
    const tabsHtml = `
      <div class="segmented">
        <button type="button" class="seg-btn ${tab === 'newgame' ? 'active' : ''}" data-menu-tab="newgame">New Game</button>
        <button type="button" class="seg-btn ${tab === 'rules' ? 'active' : ''}" data-menu-tab="rules">Rules</button>
        <button type="button" class="seg-btn ${tab === 'edit' ? 'active' : ''}" data-menu-tab="edit">Edit</button>
        <button type="button" class="seg-btn ${tab === 'chombo' ? 'active' : ''}" data-menu-tab="chombo">Chombo</button>
      </div>
    `;

    let bodyHtml = '';
    let footerHtml = '<button type="button" class="btn" id="menu-close">Close</button>';

    if (tab === 'newgame') {
      const seatLabels = ['Bottom', 'Right', 'Top', 'Left'];
      bodyHtml = `
        <div>
          <div class="field-label"><span>Player Names (Bottom / Right / Top / Left)</span></div>
          <div class="edit-grid">
            ${[0, 1, 2, 3]
              .map(
                (s) => `
                <div class="edit-card">
                  <small style="color:var(--text-muted);font-weight:700;">${seatLabels[s]} Seat</small>
                  <input class="input-box" type="text" maxlength="16" data-ng-name="${s}" value="${escapeHtml(ng.names[s])}" />
                </div>`
              )
              .join('')}
          </div>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Starting East (Dealer)</strong>
            <small>Which edge starts as 東1局 dealer</small>
          </div>
          <div style="display:flex;gap:6px;">
            <select class="select-box" id="ng-east">
              ${seatLabels.map((lbl, idx) => `<option value="${idx}" ${ng.initialEastSeat === idx ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
            <button type="button" class="btn" id="ng-random-east" title="Randomize starting East" style="padding:8px 10px;">🎲</button>
          </div>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Game Length</strong>
            <small>Hanchan (East+South) or Tonpuusen (East)</small>
          </div>
          <select class="select-box" id="ng-length">
            <option value="hanchan" ${ng.gameLength === 'hanchan' ? 'selected' : ''}>Hanchan (半荘)</option>
            <option value="tonpuu" ${ng.gameLength === 'tonpuu' ? 'selected' : ''}>Tonpuusen (東風)</option>
            <option value="endless" ${ng.gameLength === 'endless' ? 'selected' : ''}>Endless / Free</option>
          </select>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Starting / Return Score</strong>
            <small>25k→30k includes +20 Oka for 1st</small>
          </div>
          <select class="select-box" id="ng-points">
            <option value="25000-30000" ${ng.startPoints === 25000 && ng.returnPoints === 30000 ? 'selected' : ''}>25,000 / 30,000</option>
            <option value="30000-30000" ${ng.startPoints === 30000 && ng.returnPoints === 30000 ? 'selected' : ''}>30,000 / 30,000</option>
            <option value="25000-25000" ${ng.startPoints === 25000 && ng.returnPoints === 25000 ? 'selected' : ''}>25,000 / 25,000</option>
          </select>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Uma Preset</strong>
            <small>Placement bonus at settlement</small>
          </div>
          <select class="select-box" id="ng-uma">
            ${Object.entries(UMA_PRESETS)
              .map(([k, v]) => `<option value="${k}" ${ng.umaKey === k ? 'selected' : ''}>${v.label}</option>`)
              .join('')}
          </select>
        </div>
      `;
      const hasUnsavedHands =
        state.history.length > 0 && !archive.some((r) => r.id === state.gameId);
      footerHtml = `
        <button type="button" class="btn" id="menu-close">Cancel</button>
        ${hasUnsavedHands ? '<button type="button" class="btn btn-primary" id="ng-save-start">Archive & New</button>' : ''}
        <button type="button" class="btn btn-gold" id="ng-start">Start Fresh</button>
      `;
    } else if (tab === 'rules') {
      const r = state.rules;
      bodyHtml = `
        <div class="form-row">
          <div class="form-row-text">
            <strong>Kiriage Mangan (切り上げ満貫)</strong>
            <small>Round 4 han 30 fu & 3 han 60 fu up to Mangan (8,000 / 12,000)</small>
          </div>
          <button type="button" class="toggle-switch ${r.kiriageMangan ? 'on' : ''}" data-rule-toggle="kiriageMangan" aria-pressed="${r.kiriageMangan}"></button>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Kazoe Yakuman (数え役満)</strong>
            <small>13+ han counts as Yakuman (OFF caps at Sanbaiman like M-League)</small>
          </div>
          <button type="button" class="toggle-switch ${r.kazoeYakuman ? 'on' : ''}" data-rule-toggle="kazoeYakuman" aria-pressed="${r.kazoeYakuman}"></button>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Multi-Ron (Double / Triple Ron)</strong>
            <small>Allow multiple winners on one discard (OFF enforces Atamahane)</small>
          </div>
          <button type="button" class="toggle-switch ${r.multiRon ? 'on' : ''}" data-rule-toggle="multiRon" aria-pressed="${r.multiRon}"></button>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Tobi / Bust Settlement Prompt</strong>
            <small>Prompt to settle when any player drops below 0 points</small>
          </div>
          <button type="button" class="toggle-switch ${r.tobiPrompt ? 'on' : ''}" data-rule-toggle="tobiPrompt" aria-pressed="${r.tobiPrompt}"></button>
        </div>

        <div class="form-row">
          <div class="form-row-text">
            <strong>Auto-Orient Modals to Caller</strong>
            <small>Automatically rotate Ron/Tsumo dialog to face whoever tapped it</small>
          </div>
          <button type="button" class="toggle-switch ${r.autoOrientModals ? 'on' : ''}" data-rule-toggle="autoOrientModals" aria-pressed="${r.autoOrientModals}"></button>
        </div>
      `;
    } else if (tab === 'edit') {
      const dealerSeat = getDealerSeat(state);
      const totalPts = ed.scores.reduce((a, b) => a + Number(b || 0), 0) + Number(ed.kyoutaku || 0) * 1000;
      const expected = state.rules.startPoints * 4;
      const roundOptions = [];
      for (let i = 0; i < 16; i++) {
        const info = getRoundInfo(i);
        roundOptions.push(`<option value="${i}" ${ed.roundIndex === i ? 'selected' : ''}>${info.jpLabel} (${info.enLabel})</option>`);
      }

      bodyHtml = `
        <div class="edit-grid">
          ${[0, 1, 2, 3]
            .map((s) => {
              const w = WINDS[getSeatWindIndex(s, dealerSeat)];
              return `
                <div class="edit-card">
                  <small style="color:var(--gold-soft);font-weight:800;">${w.kanji} ${w.label}</small>
                  <input class="input-box" type="text" maxlength="16" data-ed-name="${s}" value="${escapeHtml(ed.names[s])}" aria-label="Player ${s + 1} name" />
                  <input class="input-box" type="number" step="100" data-ed-score="${s}" value="${ed.scores[s]}" aria-label="Player ${s + 1} score" />
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="form-row">
          <div class="form-row-text"><strong>Current Round</strong></div>
          <select class="select-box" id="ed-round">${roundOptions.join('')}</select>
        </div>

        <div class="edit-grid">
          <div class="edit-card">
            <small style="color:var(--text-muted);font-weight:700;">Honba (本場)</small>
            <input class="input-box" type="number" min="0" max="99" id="ed-honba" value="${ed.honba}" />
          </div>
          <div class="edit-card">
            <small style="color:var(--text-muted);font-weight:700;">Riichi Pot Sticks (供託)</small>
            <input class="input-box" type="number" min="0" max="50" id="ed-kyoutaku" value="${ed.kyoutaku}" />
          </div>
        </div>

        <div class="${totalPts === expected ? 'info-banner' : 'warn-banner'}" id="ed-total-check">
          Table total (scores + pot): <strong>${totalPts.toLocaleString()}</strong> / Expected: ${expected.toLocaleString()}
          ${totalPts !== expected ? ` (${formatSigned(totalPts - expected)})` : ' ✓'}
        </div>
      `;
      footerHtml = `
        <button type="button" class="btn" id="menu-close">Cancel</button>
        <button type="button" class="btn btn-primary" id="ed-save">Save Changes</button>
      `;
    } else if (tab === 'chombo') {
      const dealerSeat = getDealerSeat(state);
      const chips = [0, 1, 2, 3]
        .map((s) => {
          const p = state.players[s];
          const w = WINDS[getSeatWindIndex(s, dealerSeat)];
          return `
            <button type="button" class="seat-chip ${chomboSeat === s ? 'selected-loser' : ''}" data-chombo-seat="${s}">
              <span class="chip-wind">${w.kanji}</span>
              <span class="chip-name">${escapeHtml(p.name)}</span>
              ${s === dealerSeat ? '<span class="chip-tag">DEALER</span>' : ''}
            </button>
          `;
        })
        .join('');

      const isDealer = chomboSeat === dealerSeat;
      const previewText =
        chomboMode === 'standard'
          ? isDealer
            ? 'Dealer pays 4,000 all (-12,000 total)'
            : 'Non-dealer pays 4,000 to Dealer & 2,000 to others (-8,000 total)'
          : 'Offender pays 3,000 to each player (-9,000 total)';

      bodyHtml = `
        <div>
          <div class="field-label"><span>Chombo Offender (錯和)</span></div>
          <div class="seat-chip-grid">${chips}</div>
        </div>
        <div class="segmented">
          <button type="button" class="seg-btn ${chomboMode === 'standard' ? 'active' : ''}" data-chombo-mode="standard">Mangan Penalty (8k/12k)</button>
          <button type="button" class="seg-btn ${chomboMode === 'flat3000all' ? 'active' : ''}" data-chombo-mode="flat3000all">Flat 3,000 All (9k)</button>
        </div>
        <div class="warn-banner">
          <strong>${previewText}</strong><br/>
          Current hand is voided & replayed (dealer and honba unchanged; riichi sticks from this hand refunded).
        </div>
      `;
      footerHtml = `
        <button type="button" class="btn" id="menu-close">Cancel</button>
        <button type="button" class="btn btn-danger" id="chombo-apply">Apply Chombo Penalty</button>
      `;
    }

    setModalHeader('Table Menu', 'New game, ruleset, manual edit & Chombo');
    dom.modalBody.innerHTML = `${tabsHtml}${bodyHtml}`;
    dom.modalFooter.innerHTML = footerHtml;

    dom.modalBody.querySelectorAll('[data-menu-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        tab = btn.dataset.menuTab;
        renderMenuModal();
      });
    });

    dom.modalFooter.querySelector('#menu-close').addEventListener('click', closeModal);

    if (tab === 'newgame') {
      dom.modalBody.querySelectorAll('[data-ng-name]').forEach((inp) => {
        inp.addEventListener('input', () => {
          ng.names[Number(inp.dataset.ngName)] = inp.value;
        });
      });
      dom.modalBody.querySelector('#ng-east').addEventListener('change', (e) => {
        ng.initialEastSeat = Number(e.target.value);
      });
      dom.modalBody.querySelector('#ng-random-east').addEventListener('click', () => {
        device.playDiceRoll();
        ng.initialEastSeat = Math.floor(Math.random() * 4);
        renderMenuModal();
      });
      dom.modalBody.querySelector('#ng-length').addEventListener('change', (e) => {
        ng.gameLength = e.target.value;
      });
      dom.modalBody.querySelector('#ng-points').addEventListener('change', (e) => {
        const [s, r] = e.target.value.split('-').map(Number);
        ng.startPoints = s;
        ng.returnPoints = r;
      });
      dom.modalBody.querySelector('#ng-uma').addEventListener('change', (e) => {
        ng.umaKey = e.target.value;
      });
      const startFreshGame = () => {
        device.playWin(false);
        diffRefSeat = null;
        const fresh = createInitialState({
          names: ng.names,
          initialEastSeat: ng.initialEastSeat,
          rules: {
            ...state.rules,
            startPoints: ng.startPoints,
            returnPoints: ng.returnPoints,
            gameLength: ng.gameLength,
            uma: UMA_PRESETS[ng.umaKey].values,
          },
        });
        closeModal();
        commitState(fresh);
        showToast('New game started! Roll dice to break wall.');
      };
      dom.modalFooter.querySelector('#ng-start').addEventListener('click', startFreshGame);
      const saveAndStartBtn = dom.modalFooter.querySelector('#ng-save-start');
      if (saveAndStartBtn) {
        saveAndStartBtn.addEventListener('click', () => {
          const record = buildGameArchiveRecord(state, {
            umaKey: ng.umaKey,
            tieBreak: state.rules.tieBreak || 'seat',
            awardKyoutakuToFirst: state.kyoutaku > 0,
          });
          archive = upsertArchiveRecord(archive, record);
          saveArchive(archive);
          startFreshGame();
          showToast('Previous game archived & new game started!');
        });
      }
    } else if (tab === 'rules') {
      dom.modalBody.querySelectorAll('[data-rule-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          device.playTap();
          const key = btn.dataset.ruleToggle;
          const next = updateRules(state, { [key]: !state.rules[key] });
          commitState(next);
          renderMenuModal();
        });
      });
    } else if (tab === 'edit') {
      const updateTotalCheck = () => {
        const total = ed.scores.reduce((a, b) => a + Number(b || 0), 0) + Number(ed.kyoutaku || 0) * 1000;
        const expected = state.rules.startPoints * 4;
        const el = dom.modalBody.querySelector('#ed-total-check');
        if (!el) return;
        el.className = total === expected ? 'info-banner' : 'warn-banner';
        el.innerHTML = `Table total (scores + pot): <strong>${total.toLocaleString()}</strong> / Expected: ${expected.toLocaleString()}${total !== expected ? ` (${formatSigned(total - expected)})` : ' ✓'}`;
      };
      dom.modalBody.querySelectorAll('[data-ed-name]').forEach((inp) => {
        inp.addEventListener('input', () => {
          ed.names[Number(inp.dataset.edName)] = inp.value;
        });
      });
      dom.modalBody.querySelectorAll('[data-ed-score]').forEach((inp) => {
        inp.addEventListener('input', () => {
          ed.scores[Number(inp.dataset.edScore)] = Number(inp.value);
          updateTotalCheck();
        });
      });
      dom.modalBody.querySelector('#ed-round').addEventListener('change', (e) => {
        ed.roundIndex = Number(e.target.value);
      });
      dom.modalBody.querySelector('#ed-honba').addEventListener('input', (e) => {
        ed.honba = Math.max(0, Number(e.target.value) || 0);
      });
      dom.modalBody.querySelector('#ed-kyoutaku').addEventListener('input', (e) => {
        ed.kyoutaku = Math.max(0, Number(e.target.value) || 0);
        updateTotalCheck();
      });
      dom.modalFooter.querySelector('#ed-save').addEventListener('click', () => {
        device.playTap();
        const next = applyManualEdit(state, {
          scores: ed.scores,
          names: ed.names,
          roundIndex: ed.roundIndex,
          honba: ed.honba,
          kyoutaku: ed.kyoutaku,
          note: 'Manual table adjustment',
        });
        closeModal();
        commitState(next);
        showToast('Table state updated');
      });
    } else if (tab === 'chombo') {
      dom.modalBody.querySelectorAll('[data-chombo-seat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          device.playTap();
          chomboSeat = Number(btn.dataset.chomboSeat);
          renderMenuModal();
        });
      });
      dom.modalBody.querySelectorAll('[data-chombo-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          device.playTap();
          chomboMode = btn.dataset.chomboMode;
          renderMenuModal();
        });
      });
      dom.modalFooter.querySelector('#chombo-apply').addEventListener('click', () => {
        device.playDraw();
        const next = applyChombo(state, chomboSeat, chomboMode);
        closeModal();
        commitState(next);
        showToast(`Chombo applied to ${state.players[chomboSeat].name}`);
      });
    }
  }

  openModal({ title: 'Table Menu', originSeat: focusSeat });
  renderMenuModal();
}

// ============================================================================
// Modal 4: Hand History, Past Games Archive & Lifetime Leaderboard
// ============================================================================

function openLogModal(initialTab = 'current') {
  device.playTap();
  let tab = ['current', 'archive', 'stats'].includes(initialTab) ? initialTab : 'current'; // 'current' | 'archive' | 'stats'
  let statsFilter = 'all'; // 'all' | 'hanchan' | 'tonpuu'
  const expandedGameIds = new Set();

  function renderLogModal() {
    const tabsHtml = `
      <div class="segmented">
        <button type="button" class="seg-btn ${tab === 'current' ? 'active' : ''}" data-log-tab="current">Current (${state.history.length})</button>
        <button type="button" class="seg-btn ${tab === 'archive' ? 'active' : ''}" data-log-tab="archive">Archive (${archive.length})</button>
        <button type="button" class="seg-btn ${tab === 'stats' ? 'active' : ''}" data-log-tab="stats">Leaderboard</button>
      </div>
    `;

    let contentHtml = '';
    let subtitle = '';

    if (tab === 'current') {
      const entries = state.history;
      subtitle = `${entries.length} event${entries.length === 1 ? '' : 's'} in current game`;
      contentHtml =
        entries.length === 0
          ? '<div class="empty-state">No hands recorded yet. Call Riichi, Ron, Tsumo, or Draw to build the game log.</div>'
          : `<div class="log-list">
              ${entries
                .map((h) => {
                  const deltasHtml = (h.deltas || [])
                    .map((d, idx) =>
                      d !== 0
                        ? `<span class="log-delta-chip ${d > 0 ? 'pos' : 'neg'}">${escapeHtml(state.players[idx].name)} ${formatSigned(d)}</span>`
                        : ''
                    )
                    .join('');
                  return `
                    <div class="log-item">
                      <div class="log-item-head">
                        <span class="log-round-badge">${escapeHtml(h.roundTag || '')}</span>
                        <small style="color:var(--text-dim);">${new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                      </div>
                      <div class="log-summary">${escapeHtml(h.summary)}</div>
                      ${h.detail ? `<div class="log-detail">${escapeHtml(h.detail)}</div>` : ''}
                      ${deltasHtml ? `<div class="log-deltas">${deltasHtml}</div>` : ''}
                    </div>
                  `;
                })
                .join('')}
            </div>`;
    } else if (tab === 'archive') {
      subtitle = `${archive.length} saved game${archive.length === 1 ? '' : 's'} stored locally on this device`;
      if (archive.length === 0) {
        contentHtml = `
          <div class="empty-state">
            No archived games yet.<br/>
            Open <strong>END (精算)</strong> when finishing a game and tap <strong>Save to Archive</strong> to build your long-term history.
          </div>
        `;
      } else {
        const cardsHtml = archive
          .map((g) => {
            const dateStr = new Date(g.savedAt).toLocaleString([], {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
            const lenLabel =
              g.gameLength === 'tonpuu' ? 'Tonpuu' : g.gameLength === 'endless' ? 'Free' : 'Hanchan';
            const isExpanded = expandedGameIds.has(g.id);
            const standingsHtml = g.standings
              .map(
                (s) => `
                <div class="archive-seat-row">
                  <span><span class="rank-pill rank-${s.rank}" style="width:18px;height:18px;font-size:10px;margin-right:4px;">${s.rank}</span>${escapeHtml(s.name)}</span>
                  <span class="${s.finalPoints >= 0 ? 'pos' : 'neg'}" style="color:${s.finalPoints >= 0 ? '#34d399' : '#fb7185'};">${formatSignedFloat(s.finalPoints)}</span>
                </div>`
              )
              .join('');

            let expandedHandsHtml = '';
            if (isExpanded) {
              const hands = g.hands || [];
              expandedHandsHtml =
                hands.length === 0
                  ? '<div style="font-size:11px;color:var(--text-dim);padding:4px 0;">No hand entries logged for this game.</div>'
                  : `<div class="log-list" style="margin-top:4px;max-height:200px;overflow-y:auto;">
                      ${hands
                        .map(
                          (h) => `
                          <div class="log-item" style="padding:7px 9px;">
                            <div class="log-item-head">
                              <span class="log-round-badge">${escapeHtml(h.roundTag || '')}</span>
                            </div>
                            <div class="log-summary" style="font-size:12px;">${escapeHtml(h.summary)}</div>
                            ${h.detail ? `<div class="log-detail">${escapeHtml(h.detail)}</div>` : ''}
                          </div>`
                        )
                        .join('')}
                    </div>`;
            }

            const hCount = g.handCount ?? (g.hands?.length || 0);
            return `
              <div class="archive-card">
                <div class="archive-head">
                  <div class="archive-meta">
                    <span class="log-round-badge">${lenLabel} • ${escapeHtml(g.finalRoundTag || '')}</span>
                    <span>${escapeHtml(dateStr)}</span>
                  </div>
                  <small style="color:var(--text-dim);">${hCount} hand${hCount === 1 ? '' : 's'} • ${escapeHtml(g.umaKey || '')}</small>
                </div>
                <div class="archive-standings">${standingsHtml}</div>
                <div class="archive-card-actions">
                  <button type="button" class="btn btn-xs" data-toggle-hands="${escapeHtml(g.id)}">
                    ${isExpanded ? 'Hide Hands' : `Show Hands (${(g.hands || []).length})`}
                  </button>
                  <button type="button" class="btn btn-xs" data-delete-game="${escapeHtml(g.id)}" style="color:#fca5a5;border-color:rgba(239,68,68,0.35);">
                    Delete
                  </button>
                </div>
                ${expandedHandsHtml}
              </div>
            `;
          })
          .join('');
        contentHtml = `<div class="log-list">${cardsHtml}</div>`;
      }
    } else if (tab === 'stats') {
      const stats = computePlayerStats(archive, { gameLengthFilter: statsFilter });
      subtitle = `Lifetime stats across ${archive.length} archived game${archive.length === 1 ? '' : 's'}`;

      const filterHtml = `
        <div class="segmented">
          <button type="button" class="seg-btn ${statsFilter === 'all' ? 'active' : ''}" data-stats-filter="all">All Games</button>
          <button type="button" class="seg-btn ${statsFilter === 'hanchan' ? 'active' : ''}" data-stats-filter="hanchan">Hanchan</button>
          <button type="button" class="seg-btn ${statsFilter === 'tonpuu' ? 'active' : ''}" data-stats-filter="tonpuu">Tonpuu</button>
        </div>
      `;

      const tableHtml =
        stats.length === 0
          ? '<div class="empty-state">Save at least one finished game to see lifetime player rankings and placement stats.</div>'
          : `
            <table class="stats-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>G</th>
                  <th>Total</th>
                  <th>Avg Rk</th>
                  <th>1-2-3-4</th>
                  <th>Best</th>
                </tr>
              </thead>
              <tbody>
                ${stats
                  .map(
                    (p) => `
                    <tr>
                      <td>${escapeHtml(p.name)}</td>
                      <td>${p.games}</td>
                      <td style="color:${p.totalPoints >= 0 ? '#34d399' : '#fb7185'};">${formatSignedFloat(p.totalPoints)}</td>
                      <td>${p.avgRank.toFixed(2)}</td>
                      <td style="color:var(--text-muted);">${p.placements.join('-')}</td>
                      <td>${p.bestScore.toLocaleString()}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          `;

      const backupBarHtml = `
        <div class="backup-bar">
          <div>
            <strong style="font-size:12px;display:block;">Local PWA Storage ${storagePersisted ? '(Persistent ✓)' : '(Device Local)'}</strong>
            <small>Back up or transfer your logs anytime via JSON.</small>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-xs" id="btn-export-archive" ${archive.length === 0 ? 'disabled' : ''}>Export JSON</button>
            <button type="button" class="btn btn-xs" id="btn-import-archive">Import JSON</button>
            <input type="file" id="input-import-archive" accept=".json,application/json" hidden />
          </div>
        </div>
      `;

      contentHtml = `${filterHtml}${tableHtml}${backupBarHtml}`;
    }

    setModalHeader('History & Stats (対局記録)', subtitle);
    dom.modalBody.innerHTML = `${tabsHtml}${contentHtml}`;
    dom.modalFooter.innerHTML = `
      <button type="button" class="btn" id="log-settle">Settlement / Save</button>
      <button type="button" class="btn btn-primary" id="log-close">Done</button>
    `;

    dom.modalBody.querySelectorAll('[data-log-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        tab = btn.dataset.logTab;
        renderLogModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-toggle-hands]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        const id = btn.dataset.toggleHands;
        if (expandedGameIds.has(id)) expandedGameIds.delete(id);
        else expandedGameIds.add(id);
        renderLogModal();
      });
    });

    dom.modalBody.querySelectorAll('[data-delete-game]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.deleteGame;
        if (btn.dataset.confirmDelete !== 'yes') {
          btn.dataset.confirmDelete = 'yes';
          btn.textContent = 'Confirm?';
          return;
        }
        device.playTap();
        archive = deleteArchiveRecord(archive, id);
        saveArchive(archive);
        renderLogModal();
        showToast('Archived game deleted');
      });
    });

    dom.modalBody.querySelectorAll('[data-stats-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        statsFilter = btn.dataset.statsFilter;
        renderLogModal();
      });
    });

    const exportBtn = dom.modalBody.querySelector('#btn-export-archive');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        device.playTap();
        const bundle = buildExportBundle(archive);
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateTag = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `riichi-compass-archive-${dateTag}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast(`Exported ${archive.length} game(s) to JSON`);
      });
    }

    const importBtn = dom.modalBody.querySelector('#btn-import-archive');
    const importInput = dom.modalBody.querySelector('#input-import-archive');
    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => {
        device.playTap();
        importInput.click();
      });
      importInput.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const { merged, added } = mergeArchiveImport(archive, parsed);
          archive = merged;
          saveArchive(archive);
          renderLogModal();
          showToast(`Imported backup (+${added} new, ${archive.length} total)`);
        } catch {
          showToast('Invalid JSON backup file');
        }
      });
    }

    dom.modalFooter.querySelector('#log-close').addEventListener('click', closeModal);
    dom.modalFooter.querySelector('#log-settle').addEventListener('click', () => {
      openSettlementModal();
    });
  }

  openModal({ title: 'History & Stats' });
  renderLogModal();
}

// ============================================================================
// Modal 5: End-of-Game Uma / Oka Final Settlement Calculator
// ============================================================================

function openSettlementModal({ autoReason = null } = {}) {
  device.playTap();
  let awardKyoutaku = state.kyoutaku > 0;
  let tieBreak = state.rules.tieBreak || 'seat';
  let umaKey =
    Object.entries(UMA_PRESETS).find(
      ([, v]) => JSON.stringify(v.values) === JSON.stringify(state.rules.uma)
    )?.[0] || '10-30';

  function renderSettlement() {
    const settlement = calculateSettlement({
      players: state.players,
      initialEastSeat: state.initialEastSeat,
      kyoutaku: state.kyoutaku,
      awardKyoutakuToFirst: awardKyoutaku,
      rules: {
        ...state.rules,
        uma: UMA_PRESETS[umaKey].values,
        tieBreak,
      },
    });

    const bannerHtml =
      autoReason === 'completed'
        ? `<div class="info-banner"><strong>Game Complete!</strong> All rounds finished. Review final Uma / Oka settlement below or close to keep playing overtime.</div>`
        : autoReason === 'bust'
        ? `<div class="warn-banner"><strong>Tobi (Bust) Detected!</strong> A player dropped below 0 points. Settle the game below or close to keep playing.</div>`
        : '';

    const rowsHtml = settlement.results
      .map(
        (r) => `
        <tr>
          <td>
            <span class="rank-pill rank-${r.rank}">${r.rank}</span>
            ${escapeHtml(r.name)}
          </td>
          <td>${r.effectiveScore.toLocaleString()}${r.kyoutakuAdded ? `<br><small style="color:#fca5a5;">+${r.kyoutakuAdded.toLocaleString()} pot</small>` : ''}</td>
          <td>${formatSignedFloat(r.uma + r.oka)}</td>
          <td class="${r.finalPoints >= 0 ? 'final-pos' : 'final-neg'}">${formatSignedFloat(r.finalPoints)}</td>
        </tr>
      `
      )
      .join('');

    const kyoutakuToggleHtml =
      state.kyoutaku > 0
        ? `
          <div class="form-row">
            <div class="form-row-text">
              <strong>Award ${state.kyoutaku} leftover Riichi stick(s) to 1st</strong>
              <small>+${(state.kyoutaku * 1000).toLocaleString()} pts to top finisher</small>
            </div>
            <button type="button" class="toggle-switch ${awardKyoutaku ? 'on' : ''}" id="settle-kyoutaku"></button>
          </div>
        `
        : '';

    setModalHeader('Final Settlement (精算)', `Start ${state.rules.startPoints.toLocaleString()} / Return ${state.rules.returnPoints.toLocaleString()} • Oka +${settlement.okaTotalPts}`);
    dom.modalBody.innerHTML = `
      ${bannerHtml}
      <table class="settle-table">
        <thead>
          <tr>
            <th>Rank / Player</th>
            <th>Score</th>
            <th>Uma+Oka</th>
            <th>Final</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="form-row">
        <div class="form-row-text"><strong>Uma Preset</strong></div>
        <select class="select-box" id="settle-uma">
          ${Object.entries(UMA_PRESETS)
            .map(([k, v]) => `<option value="${k}" ${umaKey === k ? 'selected' : ''}>${v.label}</option>`)
            .join('')}
        </select>
      </div>

      <div class="form-row">
        <div class="form-row-text">
          <strong>Exact Tie Rule</strong>
          <small>Starting East priority vs split Uma/Oka</small>
        </div>
        <div class="segmented" style="width:170px;">
          <button type="button" class="seg-btn ${tieBreak === 'seat' ? 'active' : ''}" data-tie="seat">Seat</button>
          <button type="button" class="seg-btn ${tieBreak === 'split' ? 'active' : ''}" data-tie="split">Split</button>
        </div>
      </div>

      ${kyoutakuToggleHtml}

      <div class="${Math.abs(settlement.checkSum) < 0.01 ? 'info-banner' : 'warn-banner'}">
        Zero-sum check: <strong>${formatSignedFloat(settlement.checkSum)}</strong>
        • Table points: ${settlement.totalTablePoints.toLocaleString()} / ${settlement.expectedTotalPoints.toLocaleString()}
      </div>
    `;

    const alreadyArchived = archive.some((r) => r.id === state.gameId);

    dom.modalFooter.innerHTML = `
      <button type="button" class="btn" id="settle-copy">Copy</button>
      <button type="button" class="btn btn-gold" id="settle-save">${alreadyArchived ? 'Update Archive ✓' : 'Save to Archive'}</button>
      <button type="button" class="btn" id="settle-new">New Game</button>
      <button type="button" class="btn btn-primary" id="settle-close">Close</button>
    `;

    dom.modalBody.querySelector('#settle-uma').addEventListener('change', (e) => {
      umaKey = e.target.value;
      renderSettlement();
    });
    dom.modalBody.querySelectorAll('[data-tie]').forEach((btn) => {
      btn.addEventListener('click', () => {
        device.playTap();
        tieBreak = btn.dataset.tie;
        renderSettlement();
      });
    });
    const kToggle = dom.modalBody.querySelector('#settle-kyoutaku');
    if (kToggle) {
      kToggle.addEventListener('click', () => {
        device.playTap();
        awardKyoutaku = !awardKyoutaku;
        renderSettlement();
      });
    }

    dom.modalFooter.querySelector('#settle-copy').addEventListener('click', async () => {
      const lines = [
        `Riichi Mahjong Final Settlement (${UMA_PRESETS[umaKey].label})`,
        ...settlement.results.map(
          (r) => `${r.rank}. ${r.name}: ${r.effectiveScore.toLocaleString()} (${formatSignedFloat(r.finalPoints)})`
        ),
      ];
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        showToast('Settlement copied to clipboard!');
      } catch {
        showToast('Clipboard unavailable');
      }
    });

    dom.modalFooter.querySelector('#settle-save').addEventListener('click', () => {
      device.playWin(false);
      const record = buildGameArchiveRecord(state, {
        umaKey,
        tieBreak,
        awardKyoutakuToFirst: awardKyoutaku,
      });
      archive = upsertArchiveRecord(archive, record);
      saveArchive(archive);
      renderSettlement();
      showToast(`Game saved to local archive (${archive.length} total)!`);
    });

    dom.modalFooter.querySelector('#settle-new').addEventListener('click', () => {
      openMenuModal('newgame');
    });

    dom.modalFooter.querySelector('#settle-close').addEventListener('click', closeModal);
  }

  openModal({ title: 'Final Settlement' });
  renderSettlement();
}

// ============================================================================
// Event Binding & Lifecycle
// ============================================================================

function bindEvents() {
  // Delegated clicks on the 4 player trays
  dom.seatPanels.forEach((panel) => {
    panel.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      const seat = Number(target.dataset.seat);

      if (action === 'riichi') {
        handleRiichiTap(seat);
      } else if (action === 'ron') {
        openWinModal('ron', seat);
      } else if (action === 'tsumo') {
        openWinModal('tsumo', seat);
      } else if (action === 'toggle-diff') {
        handleDiffToggle(seat);
      } else if (action === 'edit-seat') {
        openMenuModal('edit', seat);
      } else if (action === 'dismiss-wall') {
        device.playTap();
        commitState(clearDiceIndicator(state));
      }
    });
  });

  // Center console controls
  dom.btnHonbaMinus.addEventListener('click', () => {
    device.playTap();
    commitState(adjustHonba(state, -1));
  });

  dom.btnHonbaPlus.addEventListener('click', () => {
    device.playTap();
    commitState(adjustHonba(state, +1));
  });

  dom.btnRollDice.addEventListener('click', handleDiceRoll);
  dom.btnDraw.addEventListener('click', openDrawModal);
  dom.btnDiff.addEventListener('click', () => {
    if (diffRefSeat !== null) {
      diffRefSeat = null;
      device.playTap();
      renderCompass();
    } else {
      handleDiffToggle(getDealerSeat(state));
    }
  });
  dom.btnSettleQuick.addEventListener('click', () => openSettlementModal());
  dom.roundDisplay.addEventListener('click', () => openMenuModal('edit'));

  // 4 Corner utility controls
  dom.btnMenu.addEventListener('click', () => openMenuModal('newgame'));
  dom.btnLog.addEventListener('click', () => openLogModal('current'));
  dom.btnUndo.addEventListener('click', () => {
    if (state.undoStack.length === 0) return;
    device.playTap();
    diffRefSeat = null;
    commitState(undoLastAction(state));
    showToast('Undid last action');
  });

  dom.btnSound.addEventListener('click', () => {
    const muted = device.toggleMute();
    renderCompass();
    showToast(muted ? 'Sound effects muted' : 'Sound effects on');
  });

  dom.btnWakeLock.addEventListener('click', async () => {
    device.playTap();
    await device.toggleWakeLock();
    renderCompass();
    showToast(
      device.wakeLockEnabled
        ? device.wakeLockSupported
          ? 'Screen Wake Lock ON'
          : 'Wake Lock unsupported in this browser'
        : 'Screen Wake Lock OFF'
    );
  });

  dom.btnFullscreen.addEventListener('click', async () => {
    device.playTap();
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Use Chrome "Add to Home Screen" for full PWA mode');
    }
  });

  // Modal controls
  dom.btnModalClose.addEventListener('click', closeModal);
  dom.btnModalRotate.addEventListener('click', () => {
    device.playTap();
    applyModalRotation(modalRotationDeg + 90);
  });
  dom.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.modalBackdrop.hidden) closeModal();
  });

  // Re-acquire Wake Lock when returning to the app or on first user gesture
  device.onWakeLockChange = () => renderCompass();
  const wakeOnGesture = () => {
    if (device.wakeLockEnabled) device.requestWakeLock();
  };
  window.addEventListener('pointerdown', wakeOnGesture, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && device.wakeLockEnabled) {
      device.requestWakeLock();
    }
  });
}

// Register offline Service Worker
function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// Boot
bindEvents();
renderCompass();
registerServiceWorker();
requestPersistentStorage().then((ok) => {
  storagePersisted = ok;
});
if (device.wakeLockEnabled) {
  device.requestWakeLock();
}
