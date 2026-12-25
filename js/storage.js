/**
 * Abaco - Persistenza locale (LocalStorage) per partita attiva, ultima configurazione,
 * rubrica amici predefinita, preset salvati e storico serate cancellabile.
 */

import { DEFAULT_CONFIG, normalizeConfig, uid } from './engine.js';

export const DEFAULT_ROSTER = [
  'Marco',
  'Scassi',
  'Elena',
  'Arianna',
  'Alessia',
  'Tonio',
  'Gigi',
  'Latte',
  'Fra Papeo',
  'Vittorio',
  'Marta',
  'Gioacchino'
];

const KEYS = {
  ACTIVE_GAME: 'abaco_active_game_v1',
  LAST_SETUP: 'abaco_last_setup_v1',
  ROSTER: 'abaco_roster_v1',
  ROSTER_SEEDED: 'abaco_default_roster_seeded_v1',
  PRESETS: 'abaco_presets_v1',
  HISTORY: 'abaco_history_v1'
};

function safeRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error('Errore salvataggio locale:', err);
  }
}

export function getDefaultPresets() {
  return [
    {
      id: 'preset_std_10_20',
      name: 'Standard 10 € (20 fiches)',
      initialBuyInForAll: true,
      config: normalizeConfig({
        mode: 'uniform',
        defaultBuyInCents: 1000,
        quickRebuyCents: 1000,
        chipsPerBuyIn: 20
      })
    },
    {
      id: 'preset_colori_10',
      name: 'Tavolo a Colori (10 €)',
      initialBuyInForAll: true,
      config: normalizeConfig({
        mode: 'colors',
        defaultBuyInCents: 1000,
        quickRebuyCents: 1000
      })
    }
  ];
}

export function saveRoster(names) {
  const clean = [];
  const seen = new Set();
  for (const n of names || []) {
    const trimmed = String(n || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase('it-IT');
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
  }
  safeWrite(KEYS.ROSTER, clean);
  return clean;
}

export function loadRoster() {
  const stored = safeRead(KEYS.ROSTER, null);
  const seeded = safeRead(KEYS.ROSTER_SEEDED, false);

  if (!Array.isArray(stored) || stored.length === 0) {
    safeWrite(KEYS.ROSTER_SEEDED, true);
    return saveRoster(DEFAULT_ROSTER);
  }

  if (!seeded) {
    safeWrite(KEYS.ROSTER_SEEDED, true);
    return saveRoster([...DEFAULT_ROSTER, ...stored]);
  }

  return stored;
}

export function resetRosterToDefault() {
  safeWrite(KEYS.ROSTER_SEEDED, true);
  return saveRoster(DEFAULT_ROSTER);
}

export function mergeIntoRoster(newNames) {
  const current = loadRoster();
  return saveRoster([...current, ...(newNames || [])]);
}

export function removeFromRoster(nameToRemove) {
  const key = String(nameToRemove || '').trim().toLocaleLowerCase('it-IT');
  const current = loadRoster().filter((n) => n.toLocaleLowerCase('it-IT') !== key);
  return saveRoster(current);
}

export function loadLastSetup() {
  const stored = safeRead(KEYS.LAST_SETUP, null);
  if (!stored) {
    return {
      selectedPlayers: [...DEFAULT_ROSTER],
      initialBuyInForAll: true,
      config: normalizeConfig(DEFAULT_CONFIG)
    };
  }
  return {
    selectedPlayers:
      Array.isArray(stored.selectedPlayers) && stored.selectedPlayers.length > 0
        ? stored.selectedPlayers
        : [...DEFAULT_ROSTER],
    initialBuyInForAll: stored.initialBuyInForAll !== false,
    config: normalizeConfig(stored.config || DEFAULT_CONFIG)
  };
}

export function saveLastSetup(setup) {
  const normalized = {
    selectedPlayers: Array.isArray(setup.selectedPlayers) ? setup.selectedPlayers : [],
    initialBuyInForAll: setup.initialBuyInForAll !== false,
    config: normalizeConfig(setup.config || DEFAULT_CONFIG)
  };
  safeWrite(KEYS.LAST_SETUP, normalized);
  return normalized;
}

export function loadPresets() {
  const stored = safeRead(KEYS.PRESETS, null);
  if (Array.isArray(stored) && stored.length > 0) {
    return stored.map((p) => ({
      id: p.id || uid('preset'),
      name: String(p.name || 'Preset').trim(),
      initialBuyInForAll: p.initialBuyInForAll !== false,
      selectedPlayers: Array.isArray(p.selectedPlayers) ? p.selectedPlayers : null,
      config: normalizeConfig(p.config)
    }));
  }
  const defaults = getDefaultPresets();
  safeWrite(KEYS.PRESETS, defaults);
  return defaults;
}

export function savePreset({ name, config, initialBuyInForAll = true, selectedPlayers = null }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Inserisci un nome per la configurazione.');
  const presets = loadPresets();
  const newPreset = {
    id: uid('preset'),
    name: trimmed,
    initialBuyInForAll,
    selectedPlayers: Array.isArray(selectedPlayers) && selectedPlayers.length > 0 ? [...selectedPlayers] : null,
    config: normalizeConfig(config)
  };
  const updated = [newPreset, ...presets];
  safeWrite(KEYS.PRESETS, updated);
  return updated;
}

export function deletePreset(presetId) {
  const updated = loadPresets().filter((p) => p.id !== presetId);
  safeWrite(KEYS.PRESETS, updated);
  return updated;
}

export function loadActiveGame() {
  return safeRead(KEYS.ACTIVE_GAME, null);
}

export function saveActiveGame(game) {
  if (!game) {
    localStorage.removeItem(KEYS.ACTIVE_GAME);
    return;
  }
  safeWrite(KEYS.ACTIVE_GAME, game);
}

export function loadHistory() {
  const stored = safeRead(KEYS.HISTORY, []);
  return Array.isArray(stored) ? stored : [];
}

export function archiveSettledGame(settledGame) {
  const history = loadHistory().filter((g) => g.id !== settledGame.id);
  const updated = [settledGame, ...history];
  safeWrite(KEYS.HISTORY, updated);
  return updated;
}

export function toggleTransferPaidInHistory(gameId, transferId) {
  const history = loadHistory().map((g) => {
    if (g.id !== gameId) return g;
    return {
      ...g,
      transfers: (g.transfers || []).map((tr) =>
        tr.id === transferId ? { ...tr, paid: !tr.paid } : tr
      )
    };
  });
  safeWrite(KEYS.HISTORY, history);
  return history;
}

export function deleteHistoryEntry(gameId) {
  const updated = loadHistory().filter((g) => g.id !== gameId);
  safeWrite(KEYS.HISTORY, updated);
  return updated;
}

export function clearAllHistory() {
  localStorage.removeItem(KEYS.HISTORY);
  return [];
}
