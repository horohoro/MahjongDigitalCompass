// Long-term local game archive, lifetime player stats, and JSON backup/restore (zero backend)

import { UMA_PRESETS, calculateSettlement, getRoundInfo } from './scoring.js';

export const ARCHIVE_STORAGE_KEY = 'mahjong_digital_compass_archive_v1';
const MAX_ARCHIVED_GAMES = 500;

/**
 * Build a compact, self-contained archive record from the current game state + settlement config.
 */
export function buildGameArchiveRecord(
  state,
  { umaKey = '10-30', tieBreak = 'seat', awardKyoutakuToFirst = true } = {}
) {
  const umaPreset = UMA_PRESETS[umaKey] || UMA_PRESETS['10-30'];
  const settlement = calculateSettlement({
    players: state.players,
    initialEastSeat: state.initialEastSeat,
    kyoutaku: state.kyoutaku,
    awardKyoutakuToFirst,
    rules: {
      ...state.rules,
      uma: umaPreset.values,
      tieBreak,
    },
  });

  const roundInfo = getRoundInfo(Math.max(0, state.roundIndex));
  const playerNames = state.players.map((p) => p.name);

  return {
    id: state.gameId || `g_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
    gameLength: state.rules.gameLength || 'hanchan',
    startPoints: state.rules.startPoints,
    returnPoints: state.rules.returnPoints,
    umaKey,
    umaLabel: umaPreset.label,
    tieBreak,
    finalRoundTag: roundInfo.jpLabel,
    handCount: state.history.filter((h) => ['ron', 'tsumo', 'draw', 'abortive_draw'].includes(h.type)).length,
    playerNames,
    standings: settlement.results.map((r) => ({
      rank: r.rank,
      seat: r.seat,
      name: r.name,
      rawScore: r.rawScore,
      effectiveScore: r.effectiveScore,
      uma: r.uma,
      oka: r.oka,
      finalPoints: r.finalPoints,
    })),
    hands: state.history.map((h) => ({
      roundTag: h.roundTag || '',
      type: h.type,
      summary: h.summary,
      detail: h.detail || '',
      deltas: Array.isArray(h.deltas) ? [...h.deltas] : [0, 0, 0, 0],
      timestamp: h.timestamp || Date.now(),
    })),
  };
}

export function loadArchive(storage = globalThis.localStorage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveArchive(records, storage = globalThis.localStorage) {
  if (!storage) return false;
  try {
    storage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(records.slice(0, MAX_ARCHIVED_GAMES)));
    return true;
  } catch {
    return false;
  }
}

/**
 * Upsert a game record by `record.id` (prevents duplicate saves for the same game).
 * Returns the updated archive list.
 */
export function upsertArchiveRecord(records, record) {
  const filtered = records.filter((r) => r.id !== record.id);
  return [record, ...filtered].slice(0, MAX_ARCHIVED_GAMES);
}

export function deleteArchiveRecord(records, gameId) {
  return records.filter((r) => r.id !== gameId);
}

/**
 * Merge imported JSON records with existing archive (deduplicating by game ID, newest first).
 */
export function mergeArchiveImport(existingRecords, importedPayload) {
  const incoming = Array.isArray(importedPayload)
    ? importedPayload
    : importedPayload && Array.isArray(importedPayload.games)
    ? importedPayload.games
    : null;

  if (!incoming) {
    throw new Error('Invalid archive JSON format.');
  }

  const map = new Map();
  for (const rec of existingRecords) {
    if (rec && rec.id && Array.isArray(rec.standings)) {
      map.set(rec.id, rec);
    }
  }

  let added = 0;
  for (const rec of incoming) {
    if (!rec || !rec.id || !Array.isArray(rec.standings) || rec.standings.length !== 4) {
      continue;
    }
    if (!map.has(rec.id)) added++;
    map.set(rec.id, rec);
  }

  const merged = [...map.values()]
    .sort((a, b) => new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime())
    .slice(0, MAX_ARCHIVED_GAMES);

  return { merged, added };
}

export function buildExportBundle(records) {
  return {
    app: 'Riichi Digital Compass',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    gameCount: records.length,
    games: records,
  };
}

/**
 * Aggregate lifetime player statistics across archived games.
 * Matches players case-insensitively by trimmed name.
 */
export function computePlayerStats(records, { gameLengthFilter = 'all' } = {}) {
  const filtered =
    gameLengthFilter === 'all'
      ? records
      : records.filter((r) => r.gameLength === gameLengthFilter);

  const byPlayer = new Map();

  for (const game of filtered) {
    if (!Array.isArray(game.standings)) continue;
    for (const s of game.standings) {
      const displayName = (s.name || 'Unknown').trim() || 'Unknown';
      const key = displayName.toLowerCase();

      if (!byPlayer.has(key)) {
        byPlayer.set(key, {
          key,
          name: displayName,
          games: 0,
          totalPoints: 0,
          rankSum: 0,
          placements: [0, 0, 0, 0], // 1st, 2nd, 3rd, 4th
          bestScore: -Infinity,
          worstScore: Infinity,
        });
      }

      const stat = byPlayer.get(key);
      stat.games += 1;
      stat.totalPoints += Number(s.finalPoints || 0);
      const rIdx = Math.min(3, Math.max(0, (Number(s.rank) || 4) - 1));
      stat.rankSum += rIdx + 1;
      stat.placements[rIdx] += 1;
      const eff = Number(s.effectiveScore ?? s.rawScore ?? 0);
      if (eff > stat.bestScore) stat.bestScore = eff;
      if (eff < stat.worstScore) stat.worstScore = eff;
    }
  }

  return [...byPlayer.values()]
    .map((p) => {
      const totalPoints = Math.round(p.totalPoints * 10) / 10;
      const avgPoints = Math.round((p.totalPoints / p.games) * 10) / 10;
      const avgRank = Math.round((p.rankSum / p.games) * 100) / 100;
      const winRate = Math.round((p.placements[0] / p.games) * 100);
      const avoidFourthRate = Math.round(((p.games - p.placements[3]) / p.games) * 100);
      return {
        ...p,
        totalPoints,
        avgPoints,
        avgRank,
        winRate,
        avoidFourthRate,
      };
    })
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return a.avgRank - b.avgRank;
    });
}

/**
 * Ask the browser to persist origin storage so Android/Chrome won't evict saved games under disk pressure.
 */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported storage APIs
  }
  return false;
}
