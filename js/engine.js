/**
 * Abaco - Motore matematico per banca virtuale fiches, cash-in/cash-out e saldi minimi.
 * Tutti i calcoli monetari usano centesimi interi per evitare qualsiasi errore di virgola mobile.
 */

export const DEFAULT_CHIP_COLORS = [
  { id: 'white', name: 'Bianca', hex: '#f8fafc', rim: '#64748b', textHex: '#0f172a', valueCents: 50 },
  { id: 'red', name: 'Rossa', hex: '#dc2626', rim: '#fecaca', textHex: '#ffffff', valueCents: 100 },
  { id: 'blue', name: 'Blu', hex: '#2563eb', rim: '#bfdbfe', textHex: '#ffffff', valueCents: 200 },
  { id: 'green', name: 'Verde', hex: '#16a34a', rim: '#bbf7d0', textHex: '#ffffff', valueCents: 500 },
  { id: 'black', name: 'Nera', hex: '#18181b', rim: '#fbbf24', textHex: '#ffffff', valueCents: 1000 }
];

export const DEFAULT_CONFIG = {
  mode: 'uniform', // 'uniform' | 'colors'
  defaultBuyInCents: 1000, // 10,00 €
  quickRebuyCents: 1000, // 10,00 €
  chipsPerBuyIn: 20, // 20 fiches per 10,00 € => 0,50 € / fiche
  colors: DEFAULT_CHIP_COLORS
};

let idCounter = 0;
export function uid(prefix = 'id') {
  idCounter = (idCounter + 1) % 1000000;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

/**
 * Formatta centesimi interi in valuta italiana (es. 1000 -> "10,00 €", +600 -> "+6,00 €")
 */
export function formatCents(cents, { showSign = false, compactZero = false } = {}) {
  const safe = Math.round(Number(cents) || 0);
  if (safe === 0 && compactZero) return '0 €';
  const abs = Math.abs(safe);
  const euros = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  const sign = safe < 0 ? '-' : showSign && safe > 0 ? '+' : '';
  return `${sign}${euros},${rem} €`;
}

/**
 * Formatta un numero di fiches (es. 20 -> "20", 12.5 -> "12,5")
 */
export function formatChips(count) {
  const num = Number(count);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded).replace('.', ',');
}

/**
 * Converte input testuale in euro (es. "10", "10,50", "10.5") in centesimi interi.
 * Restituisce null se non valido.
 */
export function parseEuroToCents(raw, { allowZero = true, allowNegative = false } = {}) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/€/g, '').replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  if (!allowNegative && cents < 0) return null;
  if (!allowZero && cents === 0) return null;
  return cents;
}

/**
 * Converte input testuale di fiches in numero (>= 0).
 */
export function parseChipCount(raw, { allowZero = true } = {}) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  if (!allowZero && value === 0) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Normalizza e valida la configurazione della serata.
 */
export function normalizeConfig(partial = {}) {
  const defaultBuyInCents = Math.max(50, Math.round(Number(partial.defaultBuyInCents) || DEFAULT_CONFIG.defaultBuyInCents));
  const quickRebuyCents = Math.max(50, Math.round(Number(partial.quickRebuyCents) || defaultBuyInCents));
  const chipsPerBuyIn = Math.max(1, Math.round((Number(partial.chipsPerBuyIn) || DEFAULT_CONFIG.chipsPerBuyIn) * 100) / 100);
  const mode = partial.mode === 'colors' ? 'colors' : 'uniform';
  const colors = Array.isArray(partial.colors) && partial.colors.length > 0
    ? partial.colors.map((c, idx) => ({
        id: c.id || `col_${idx}`,
        name: String(c.name || `Colore ${idx + 1}`).trim(),
        hex: c.hex || '#e2e8f0',
        rim: c.rim || '#64748b',
        textHex: c.textHex || '#0f172a',
        valueCents: Math.max(1, Math.round(Number(c.valueCents) || 50))
      }))
    : DEFAULT_CHIP_COLORS.map((c) => ({ ...c }));

  return {
    mode,
    defaultBuyInCents,
    quickRebuyCents,
    chipsPerBuyIn,
    colors
  };
}

/**
 * Valore di 1 singola fiche in centesimi (può essere decimale se es. 10€ = 30 fiches, ma usato per display).
 */
export function getSingleChipCents(config) {
  return config.defaultBuyInCents / config.chipsPerBuyIn;
}

/**
 * Converte numero di fiches (modalità valore unico) in centesimi arrotondati al centesimo.
 */
export function chipsToCents(chips, config) {
  const safeChips = Number(chips) || 0;
  return Math.round((safeChips * config.defaultBuyInCents) / config.chipsPerBuyIn);
}

/**
 * Converte centesimi in numero equivalente di fiches (modalità valore unico).
 */
export function centsToChips(cents, config) {
  const safeCents = Number(cents) || 0;
  return Math.round(((safeCents * config.chipsPerBuyIn) / config.defaultBuyInCents) * 100) / 100;
}

/**
 * Calcola i centesimi totali da una mappa { [colorId]: quantita } in modalità colori.
 */
export function colorCountsToCents(colorCounts = {}, colors = DEFAULT_CHIP_COLORS) {
  let total = 0;
  for (const col of colors) {
    const qty = Math.max(0, Number(colorCounts[col.id]) || 0);
    total += Math.round(qty * col.valueCents);
  }
  return total;
}

function nowTimeLabel(date = new Date()) {
  return date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

function cloneGameData(game) {
  return JSON.parse(
    JSON.stringify({
      status: game.status,
      players: game.players,
      events: game.events
    })
  );
}

function pushUndoSnapshot(game) {
  const undoStack = Array.isArray(game.undoStack) ? [...game.undoStack] : [];
  undoStack.push(cloneGameData(game));
  if (undoStack.length > 30) undoStack.shift();
  return undoStack;
}

/**
 * Crea una nuova serata con i giocatori selezionati e la quota iniziale già caricata.
 */
export function createGame({ playerNames, config: rawConfig, initialBuyInForAll = true, now = new Date() }) {
  const config = normalizeConfig(rawConfig);
  const cleanNames = [];
  const seen = new Set();

  for (const raw of playerNames || []) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase('it-IT');
    if (seen.has(key)) continue;
    seen.add(key);
    cleanNames.push(trimmed);
  }

  if (cleanNames.length < 2) {
    throw new Error('Seleziona almeno 2 giocatori per iniziare la serata.');
  }

  const startBuyIn = initialBuyInForAll ? config.defaultBuyInCents : 0;
  const players = cleanNames.map((name) => ({
    id: uid('p'),
    name,
    buyInCents: startBuyIn,
    buyInCount: startBuyIn > 0 ? 1 : 0,
    status: 'active', // 'active' | 'exited'
    cashOutCents: null,
    cashOutChips: null,
    cashOutColorCounts: null,
    adjustmentCents: 0,
    exitedAt: null
  }));

  const chipNote =
    config.mode === 'uniform' && startBuyIn > 0
      ? ` (${formatChips(centsToChips(startBuyIn, config))} fiches a testa)`
      : '';

  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: 'start',
      text:
        startBuyIn > 0
          ? `Tavolo avviato: ${players.length} giocatori con ${formatCents(startBuyIn)}${chipNote}`
          : `Tavolo avviato con ${players.length} giocatori`
    }
  ];

  return {
    id: uid('game'),
    createdAt: now.toISOString(),
    finishedAt: null,
    status: 'live', // 'live' | 'settled'
    config,
    players,
    events,
    discrepancyResolution: null,
    transfers: [],
    undoStack: []
  };
}

/**
 * Aggiunge una ricarica (rebuy) o correzione al buy-in di un giocatore attivo.
 */
export function addRebuy(game, playerId, amountCents, now = new Date()) {
  const delta = Math.round(Number(amountCents) || 0);
  if (delta === 0) return game;

  const target = game.players.find((p) => p.id === playerId);
  if (!target || target.status !== 'active') return game;
  if (target.buyInCents + delta < 0) {
    throw new Error('Il totale preso da un giocatore non può scendere sotto 0,00 €.');
  }

  const undoStack = pushUndoSnapshot(game);
  const players = game.players.map((p) => {
    if (p.id !== playerId) return p;
    return {
      ...p,
      buyInCents: p.buyInCents + delta,
      buyInCount: delta > 0 ? p.buyInCount + 1 : Math.max(0, p.buyInCount - 1)
    };
  });

  const chipInfo =
    game.config.mode === 'uniform'
      ? ` (${delta > 0 ? '+' : ''}${formatChips(centsToChips(delta, game.config))} fiches)`
      : '';

  const actionVerb = delta > 0 ? 'prende' : 'corregge buy-in di';
  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: delta > 0 ? 'rebuy' : 'correction',
      text: `${target.name} ${actionVerb} ${formatCents(delta, { showSign: delta < 0 })}${chipInfo}`
    },
    ...game.events
  ];

  return { ...game, players, events, undoStack };
}

/**
 * Aggiunge un nuovo giocatore a partita in corso (es. arriva D).
 */
export function addLatePlayer(game, name, initialBuyInCents, now = new Date()) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    throw new Error('Inserisci il nome del giocatore.');
  }
  const exists = game.players.some(
    (p) => p.name.toLocaleLowerCase('it-IT') === trimmed.toLocaleLowerCase('it-IT')
  );
  if (exists) {
    throw new Error(`"${trimmed}" è già presente in questa serata.`);
  }

  const buyIn = Math.max(0, Math.round(Number(initialBuyInCents) ?? game.config.defaultBuyInCents));
  const undoStack = pushUndoSnapshot(game);

  const newPlayer = {
    id: uid('p'),
    name: trimmed,
    buyInCents: buyIn,
    buyInCount: buyIn > 0 ? 1 : 0,
    status: 'active',
    cashOutCents: null,
    cashOutChips: null,
    cashOutColorCounts: null,
    adjustmentCents: 0,
    exitedAt: null
  };

  const chipInfo =
    game.config.mode === 'uniform' && buyIn > 0
      ? ` (${formatChips(centsToChips(buyIn, game.config))} fiches)`
      : '';

  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: 'join',
      text: `${trimmed} entra al tavolo con ${formatCents(buyIn)}${chipInfo}`
    },
    ...game.events
  ];

  return {
    ...game,
    players: [...game.players, newPlayer],
    events,
    undoStack
  };
}

/**
 * Rimuove un giocatore aggiunto per errore (solo se ce ne sono almeno altri 2).
 */
export function removePlayerFromGame(game, playerId, now = new Date()) {
  if (game.players.length <= 2) {
    throw new Error('Servono almeno 2 giocatori nella serata.');
  }
  const target = game.players.find((p) => p.id === playerId);
  if (!target) return game;

  const undoStack = pushUndoSnapshot(game);
  const players = game.players.filter((p) => p.id !== playerId);
  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: 'remove',
      text: `${target.name} rimosso dal tavolo`
    },
    ...game.events
  ];
  return { ...game, players, events, undoStack };
}

/**
 * Registra il cash-out anticipato di un giocatore che deve andare via prima (es. A).
 * Le sue fiches tornano nella scatola e il suo saldo netto viene bloccato.
 */
export function earlyExitPlayer(
  game,
  playerId,
  { cashOutCents, cashOutChips = null, cashOutColorCounts = null },
  now = new Date()
) {
  const target = game.players.find((p) => p.id === playerId);
  if (!target) return game;

  const activeOthers = game.players.filter((p) => p.status === 'active' && p.id !== playerId);
  if (activeOthers.length < 1) {
    throw new Error('Per l’ultimo giocatore rimasto usa direttamente "Fine Partita & Conti".');
  }

  const safeCents = Math.max(0, Math.round(Number(cashOutCents) || 0));
  const netCents = safeCents - target.buyInCents;
  const undoStack = pushUndoSnapshot(game);

  const players = game.players.map((p) => {
    if (p.id !== playerId) return p;
    return {
      ...p,
      status: 'exited',
      cashOutCents: safeCents,
      cashOutChips: cashOutChips !== null ? Number(cashOutChips) : null,
      cashOutColorCounts: cashOutColorCounts ? { ...cashOutColorCounts } : null,
      adjustmentCents: 0,
      exitedAt: now.toISOString()
    };
  });

  const chipInfo =
    game.config.mode === 'uniform' && cashOutChips !== null
      ? `${formatChips(cashOutChips)} fiches = `
      : '';

  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: 'exit',
      text: `${target.name} esce prima (${chipInfo}${formatCents(safeCents)} · Saldo: ${formatCents(netCents, { showSign: true })})`
    },
    ...game.events
  ];

  return { ...game, players, events, undoStack };
}

/**
 * Riapre un giocatore che era stato segnato come uscito (se rientra o per correggere l'uscita).
 */
export function reopenExitedPlayer(game, playerId, now = new Date()) {
  const target = game.players.find((p) => p.id === playerId);
  if (!target || target.status !== 'exited') return game;

  const undoStack = pushUndoSnapshot(game);
  const players = game.players.map((p) => {
    if (p.id !== playerId) return p;
    return {
      ...p,
      status: 'active',
      cashOutCents: null,
      cashOutChips: null,
      cashOutColorCounts: null,
      adjustmentCents: 0,
      exitedAt: null
    };
  });

  const events = [
    {
      id: uid('ev'),
      time: nowTimeLabel(now),
      kind: 'reopen',
      text: `${target.name} rimesso attivo al tavolo`
    },
    ...game.events
  ];

  return { ...game, players, events, undoStack };
}

/**
 * Annulla l'ultima azione effettuata al tavolo.
 */
export function undoLastAction(game) {
  if (!Array.isArray(game.undoStack) || game.undoStack.length === 0) return game;
  const undoStack = [...game.undoStack];
  const prev = undoStack.pop();
  return {
    ...game,
    status: prev.status,
    players: prev.players,
    events: prev.events,
    undoStack
  };
}

/**
 * Calcola i totali correnti della banca virtuale e delle fiches attese sul tavolo.
 */
export function getTableSummary(game) {
  let totalBankCents = 0;
  let exitedCashOutCents = 0;
  let activeCount = 0;
  let exitedCount = 0;

  for (const p of game.players) {
    totalBankCents += p.buyInCents;
    if (p.status === 'exited') {
      exitedCount += 1;
      exitedCashOutCents += p.cashOutCents || 0;
    } else {
      activeCount += 1;
    }
  }

  const expectedOnTableCents = totalBankCents - exitedCashOutCents;

  return {
    totalBankCents,
    exitedCashOutCents,
    expectedOnTableCents,
    totalBankChips: game.config.mode === 'uniform' ? centsToChips(totalBankCents, game.config) : null,
    expectedOnTableChips:
      game.config.mode === 'uniform' ? centsToChips(expectedOnTableCents, game.config) : null,
    activeCount,
    exitedCount
  };
}

/**
 * Distribuisce `deltaCents` (positivo o negativo) in parti uguali al centesimo tra una lista di ID.
 */
function splitCentsEqually(deltaCents, playerIds) {
  const map = {};
  const n = playerIds.length;
  if (n === 0 || deltaCents === 0) return map;

  const sign = deltaCents >= 0 ? 1 : -1;
  const abs = Math.abs(deltaCents);
  const base = Math.floor(abs / n);
  const remainder = abs % n;

  for (let i = 0; i < n; i++) {
    map[playerIds[i]] = sign * (base + (i < remainder ? 1 : 0));
  }
  return map;
}

/**
 * Calcola l'anteprima dei conti finali, eventuale differenza fiches ("fiche sotto il divano")
 * e i saldi netti pareggiati a somma zero.
 *
 * @param {object} game - Partita corrente
 * @param {Record<string, { cashOutCents: number, cashOutChips?: number|null, cashOutColorCounts?: object|null }>} finalCounts
 * @param {'none'|'split'|'leader'} resolutionMode
 *   - 'none': nessun pareggio automatico applicato
 *   - 'split': spalma la differenza in parti uguali tra i giocatori presenti a fine tavolo
 *   - 'leader': se mancano fiches abbuona a chi è più in passivo; se avanzano fiches scala da chi vince di più
 */
export function computeClosingPreview(game, finalCounts = {}, resolutionMode = 'none') {
  const summary = getTableSummary(game);
  const activePlayers = game.players.filter((p) => p.status === 'active');

  let countedOnTableCents = 0;
  let allActiveEntered = true;

  for (const p of activePlayers) {
    const entry = finalCounts[p.id];
    if (!entry || entry.cashOutCents === null || entry.cashOutCents === undefined) {
      allActiveEntered = false;
    } else {
      countedOnTableCents += Math.max(0, Math.round(Number(entry.cashOutCents) || 0));
    }
  }

  // discrepancyCents < 0 => mancano fiches rispetto alla banca
  // discrepancyCents > 0 => ci sono più fiches rispetto alla banca
  const discrepancyCents = countedOnTableCents - summary.expectedOnTableCents;
  const adjustmentNeededCents = -discrepancyCents; // quanto aggiungere agli attivi per far tornare somma saldi == 0

  const adjustmentsById = {};
  let appliedStrategyLabel = null;

  if (allActiveEntered && discrepancyCents !== 0 && resolutionMode !== 'none' && activePlayers.length > 0) {
    if (resolutionMode === 'split') {
      const ids = activePlayers.map((p) => p.id);
      Object.assign(adjustmentsById, splitCentsEqually(adjustmentNeededCents, ids));
      appliedStrategyLabel = 'Differenza divisa in parti uguali tra i presenti';
    } else if (resolutionMode === 'leader') {
      // Calcola i netti grezzi dei presenti al tavolo finale
      const rawActive = activePlayers.map((p) => {
        const rawOut = Math.max(0, Math.round(Number(finalCounts[p.id]?.cashOutCents) || 0));
        return { id: p.id, name: p.name, rawNet: rawOut - p.buyInCents };
      });

      if (discrepancyCents < 0) {
        // Mancano fiches (adjustmentNeededCents > 0): abbuoniamo a chi sta perdendo di più al tavolo
        rawActive.sort((a, b) => a.rawNet - b.rawNet);
        const target = rawActive[0];
        if (target && target.rawNet < 0) {
          adjustmentsById[target.id] = adjustmentNeededCents;
          appliedStrategyLabel = `Ammanco di ${formatCents(Math.abs(discrepancyCents))} abbuonato a ${target.name}`;
        } else {
          Object.assign(
            adjustmentsById,
            splitCentsEqually(
              adjustmentNeededCents,
              activePlayers.map((p) => p.id)
            )
          );
          appliedStrategyLabel = 'Differenza divisa in parti uguali tra i presenti';
        }
      } else {
        // Fiches in più (adjustmentNeededCents < 0): scaliamo da chi sta vincendo di più al tavolo
        rawActive.sort((a, b) => b.rawNet - a.rawNet);
        const target = rawActive[0];
        if (target && target.rawNet > 0) {
          adjustmentsById[target.id] = adjustmentNeededCents;
          appliedStrategyLabel = `Eccedenza di ${formatCents(discrepancyCents)} scalata da ${target.name}`;
        } else {
          Object.assign(
            adjustmentsById,
            splitCentsEqually(
              adjustmentNeededCents,
              activePlayers.map((p) => p.id)
            )
          );
          appliedStrategyLabel = 'Differenza divisa in parti uguali tra i presenti';
        }
      }
    }
  }

  const playerRows = game.players.map((p) => {
    const isExited = p.status === 'exited';
    const entry = isExited ? p : finalCounts[p.id] || {};
    const rawCashOutCents =
      entry.cashOutCents !== null && entry.cashOutCents !== undefined
        ? Math.max(0, Math.round(Number(entry.cashOutCents) || 0))
        : 0;
    const adjustmentCents = isExited ? 0 : adjustmentsById[p.id] || 0;
    const finalCashOutCents = rawCashOutCents + adjustmentCents;
    const netCents = finalCashOutCents - p.buyInCents;

    return {
      id: p.id,
      name: p.name,
      status: p.status,
      buyInCents: p.buyInCents,
      buyInCount: p.buyInCount,
      rawCashOutCents,
      cashOutChips: entry.cashOutChips ?? null,
      cashOutColorCounts: entry.cashOutColorCounts ?? null,
      adjustmentCents,
      finalCashOutCents,
      netCents
    };
  });

  const netSumCents = playerRows.reduce((acc, r) => acc + r.netCents, 0);
  const isBalanced = allActiveEntered && netSumCents === 0;
  const transfers = isBalanced ? computeOptimalTransfers(playerRows) : [];

  return {
    allActiveEntered,
    expectedOnTableCents: summary.expectedOnTableCents,
    expectedOnTableChips: summary.expectedOnTableChips,
    countedOnTableCents,
    countedOnTableChips:
      game.config.mode === 'uniform' ? centsToChips(countedOnTableCents, game.config) : null,
    discrepancyCents,
    discrepancyChips:
      game.config.mode === 'uniform' ? centsToChips(discrepancyCents, game.config) : null,
    isBalanced,
    appliedStrategyLabel,
    playerRows,
    transfers
  };
}

/**
 * Risolve un singolo sottoinsieme a somma zero con matching greedy debitore-creditore in |S| - 1 passaggi.
 */
function settleZeroSumGroupGreedy(members) {
  const debtors = members
    .filter((m) => m.netCents < 0)
    .map((m) => ({ id: m.id, name: m.name, amount: -m.netCents }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = members
    .filter((m) => m.netCents > 0)
    .map((m) => ({ id: m.id, name: m.name, amount: m.netCents }))
    .sort((a, b) => b.amount - a.amount);

  const result = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0) {
      result.push({
        id: uid('tr'),
        fromId: debtors[i].id,
        fromName: debtors[i].name,
        toId: creditors[j].id,
        toName: creditors[j].name,
        amountCents: pay,
        paid: false
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount === 0) i++;
    if (creditors[j].amount === 0) j++;
  }

  return result;
}

/**
 * Calcola il numero matematicamente MINIMO di passaggi di denaro ("stile Splitwise")
 * tramite programmazione dinamica esatta su sottoinsiemi a somma zero O(K * 2^K) per K <= 15,
 * con fallback greedy per tavoli enormi (K > 15).
 */
export function computeOptimalTransfers(balances) {
  const nonZero = balances
    .map((b) => ({ id: b.id, name: b.name, netCents: Math.round(Number(b.netCents) || 0) }))
    .filter((b) => b.netCents !== 0);

  if (nonZero.length === 0) return [];

  const totalCheck = nonZero.reduce((s, b) => s + b.netCents, 0);
  if (totalCheck !== 0) {
    throw new Error(`Impossibile calcolare i bonifici: i saldi non sommano a zero (${totalCheck}).`);
  }

  const k = nonZero.length;
  if (k > 15) {
    return settleZeroSumGroupGreedy(nonZero);
  }

  const totalMasks = 1 << k;
  const subsetSum = new Int32Array(totalMasks);
  for (let i = 0; i < k; i++) {
    const bit = 1 << i;
    const val = nonZero[i].netCents;
    for (let mask = 0; mask < bit; mask++) {
      subsetSum[bit | mask] = subsetSum[mask] + val;
    }
  }

  const count = new Uint8Array(totalMasks);
  const usedMask = new Int32Array(totalMasks);
  const groupMask = new Int32Array(totalMasks);

  for (let mask = 1; mask < totalMasks; mask++) {
    let bestCount = 0;
    let bestUsed = 0;

    for (let i = 0; i < k; i++) {
      const bit = 1 << i;
      if ((mask & bit) === 0) continue;
      const prev = mask ^ bit;
      if (count[prev] > bestCount) {
        bestCount = count[prev];
        bestUsed = usedMask[prev];
      }
    }

    if (subsetSum[mask] === 0) {
      count[mask] = bestCount + 1;
      usedMask[mask] = mask;
      groupMask[mask] = mask ^ bestUsed;
    } else {
      count[mask] = bestCount;
      usedMask[mask] = bestUsed;
    }
  }

  const transfers = [];
  let cur = totalMasks - 1;
  while (cur > 0) {
    const g = groupMask[cur];
    if (!g) {
      // Sicurezza estrema: risolve tutto il residuo
      const rem = [];
      for (let i = 0; i < k; i++) {
        if (cur & (1 << i)) rem.push(nonZero[i]);
      }
      transfers.push(...settleZeroSumGroupGreedy(rem));
      break;
    }
    const members = [];
    for (let i = 0; i < k; i++) {
      if (g & (1 << i)) members.push(nonZero[i]);
    }
    transfers.push(...settleZeroSumGroupGreedy(members));
    cur ^= g;
  }

  // Ordina per nome di chi paga e poi per importo decrescente per massima leggibilità
  transfers.sort((a, b) => a.fromName.localeCompare(b.fromName, 'it') || b.amountCents - a.amountCents);
  return transfers;
}

/**
 * Chiude definitivamente la serata salvando i saldi e i passaggi ottimizzati.
 */
export function finalizeGame(game, finalCounts, resolutionMode = 'none', now = new Date()) {
  const preview = computeClosingPreview(game, finalCounts, resolutionMode);
  if (!preview.allActiveEntered) {
    throw new Error('Inserisci le fiches finali di tutti i giocatori rimasti al tavolo.');
  }
  if (!preview.isBalanced) {
    throw new Error('I conti non sono ancora in pareggio: scegli come gestire la differenza di fiches.');
  }

  const rowMap = new Map(preview.playerRows.map((r) => [r.id, r]));
  const players = game.players.map((p) => {
    const row = rowMap.get(p.id);
    return {
      ...p,
      cashOutCents: row.rawCashOutCents,
      cashOutChips: row.cashOutChips,
      cashOutColorCounts: row.cashOutColorCounts,
      adjustmentCents: row.adjustmentCents,
      finalCashOutCents: row.finalCashOutCents,
      netCents: row.netCents
    };
  });

  return {
    ...game,
    status: 'settled',
    finishedAt: now.toISOString(),
    players,
    discrepancyResolution:
      preview.discrepancyCents !== 0
        ? {
            discrepancyCents: preview.discrepancyCents,
            mode: resolutionMode,
            label: preview.appliedStrategyLabel
          }
        : null,
    transfers: preview.transfers,
    undoStack: []
  };
}

/**
 * Genera un testo chiaro e ordinato per WhatsApp (markdown *grassetto* / _corsivo_)
 * oppure testo semplice per altre app, con il link per aprire o installare Abaco.
 */
export function buildShareText(settledGame, { whatsapp = true } = {}) {
  const b = (s) => (whatsapp ? `*${s}*` : s);
  const it = (s) => (whatsapp ? `_${s}_` : s);
  const APP_URL = 'https://marcolavecchia.github.io/abaco/';

  const dateStr = new Date(settledGame.finishedAt || settledGame.createdAt).toLocaleDateString('it-IT', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const totalBank = settledGame.players.reduce((s, p) => s + p.buyInCents, 0);
  const sortedPlayers = [...settledGame.players].sort((a, b2) => (b2.netCents ?? 0) - (a.netCents ?? 0));

  const lines = [];
  lines.push(`🎲 ${b(`ABACO · Conti serata (${dateStr})`)}`);
  lines.push(`Banca totale: ${formatCents(totalBank)}`);
  lines.push('');
  lines.push(`💸 ${b('CHI PAGA CHI')}`);

  if (!settledGame.transfers || settledGame.transfers.length === 0) {
    lines.push('Tutti in pari! Nessun passaggio necessario.');
  } else {
    for (const tr of settledGame.transfers) {
      const check = tr.paid ? ' ✅' : '';
      lines.push(`• ${b(tr.fromName)} → ${b(tr.toName)}: ${b(formatCents(tr.amountCents))}${check}`);
    }
  }

  lines.push('');
  lines.push(`📊 ${b('SALDI')}`);

  for (const p of sortedPlayers) {
    const finalOut = p.finalCashOutCents ?? p.cashOutCents ?? 0;
    const net = p.netCents ?? finalOut - p.buyInCents;
    const icon = net > 0 ? '🟢' : net < 0 ? '🔴' : '⚪';
    const exitTag = p.status === 'exited' ? ` ${it('(uscito prima)')}` : '';
    lines.push(
      `${icon} ${b(p.name)}: ${formatCents(net, { showSign: true })} (${formatCents(p.buyInCents)} → ${formatCents(finalOut)})${exitTag}`
    );
  }

  if (settledGame.discrepancyResolution?.label) {
    lines.push(it(`Nota: ${settledGame.discrepancyResolution.label}`));
  }

  lines.push('');
  lines.push(`📲 ${it('Conti fatti con Abaco — aprila o installala qui:')}`);
  lines.push(APP_URL);

  return lines.join('\n');
}
