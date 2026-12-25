import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame,
  addRebuy,
  addLatePlayer,
  earlyExitPlayer,
  reopenExitedPlayer,
  undoLastAction,
  getTableSummary,
  computeClosingPreview,
  computeOptimalTransfers,
  finalizeGame,
  chipsToCents,
  centsToChips,
  colorCountsToCents,
  formatCents,
  parseEuroToCents,
  buildShareText,
  DEFAULT_CHIP_COLORS
} from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/storage.js';

test('Scenario completo utente: A, B, C iniziali + rebuy B + ingresso D + uscita anticipata A + chiusura finale', () => {
  // 10 € = 20 fiches (0,50 € a fiche)
  let game = createGame({
    playerNames: ['A', 'B', 'C'],
    config: { mode: 'uniform', defaultBuyInCents: 1000, quickRebuyCents: 1000, chipsPerBuyIn: 20 },
    initialBuyInForAll: true
  });

  let summary = getTableSummary(game);
  assert.equal(summary.totalBankCents, 3000);
  assert.equal(summary.totalBankChips, 60);

  // B prende altri 10 € di fiches
  const bId = game.players.find((p) => p.name === 'B').id;
  game = addRebuy(game, bId, 1000);
  assert.equal(getTableSummary(game).totalBankCents, 4000);

  // Arriva D e prende 10 €
  game = addLatePlayer(game, 'D', 1000);
  assert.equal(getTableSummary(game).totalBankCents, 5000);
  assert.equal(getTableSummary(game).expectedOnTableChips, 100);

  // A ha un imprevisto ed esce con 32 fiches (= 16,00 €, quindi netto +6,00 €)
  const aId = game.players.find((p) => p.name === 'A').id;
  game = earlyExitPlayer(game, aId, {
    cashOutChips: 32,
    cashOutCents: chipsToCents(32, game.config)
  });

  summary = getTableSummary(game);
  assert.equal(summary.exitedCashOutCents, 1600);
  assert.equal(summary.expectedOnTableCents, 3400);
  assert.equal(summary.expectedOnTableChips, 68);

  // Fine serata: B ha 10 fiches (5€), C ha 22 fiches (11€), D ha 36 fiches (18€) -> Totale 68 fiches
  const cId = game.players.find((p) => p.name === 'C').id;
  const dId = game.players.find((p) => p.name === 'D').id;

  const finalCounts = {
    [bId]: { cashOutChips: 10, cashOutCents: chipsToCents(10, game.config) },
    [cId]: { cashOutChips: 22, cashOutCents: chipsToCents(22, game.config) },
    [dId]: { cashOutChips: 36, cashOutCents: chipsToCents(36, game.config) }
  };

  const preview = computeClosingPreview(game, finalCounts, 'none');
  assert.equal(preview.discrepancyCents, 0);
  assert.equal(preview.isBalanced, true);

  const settled = finalizeGame(game, finalCounts, 'none');
  const netByName = Object.fromEntries(settled.players.map((p) => [p.name, p.netCents]));
  assert.deepEqual(netByName, {
    A: 600,
    B: -1500,
    C: 100,
    D: 800
  });

  // B è l'unico debitore (-15€) e paga A (6€), C (1€), D (8€)
  assert.equal(settled.transfers.length, 3);
  const transferMap = Object.fromEntries(
    settled.transfers.map((t) => [`${t.fromName}->${t.toName}`, t.amountCents])
  );
  assert.deepEqual(transferMap, {
    'B->D': 800,
    'B->A': 600,
    'B->C': 100
  });

  const share = buildShareText(settled);
  assert.match(share, /SALDI GIOCATORI/);
  assert.match(share, /CHI PAGA CHI/);
  assert.match(share, /uscito prima/);
});

test('Ottimizzatore DP trova il minimo assoluto di bonifici (meglio del greedy ingenuo)', () => {
  // Caso classico dove il greedy ingenuo fa 4 bonifici ma l'ottimo ne fa 3:
  // {A: -300, B: -300, D: +600} -> 2 bonifici e {C: -400, E: +400} -> 1 bonifico = 3 totali!
  const balances = [
    { id: '1', name: 'A', netCents: -300 },
    { id: '2', name: 'B', netCents: -300 },
    { id: '3', name: 'C', netCents: -400 },
    { id: '4', name: 'D', netCents: 600 },
    { id: '5', name: 'E', netCents: 400 }
  ];

  const transfers = computeOptimalTransfers(balances);
  assert.equal(transfers.length, 3);

  // Verifica che i flussi ricostruiscano esattamente ogni saldo
  const check = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  for (const t of transfers) {
    check[t.fromName] -= t.amountCents;
    check[t.toName] += t.amountCents;
  }
  assert.deepEqual(check, { A: -300, B: -300, C: -400, D: 600, E: 400 });
});

test('Gestione "fiche sotto il divano" (ammanco ed eccedenza) mantiene somma saldi esattamente zero', () => {
  const game = createGame({
    playerNames: ['Marco', 'Luca', 'Paolo'],
    config: { mode: 'uniform', defaultBuyInCents: 1000, chipsPerBuyIn: 20 }
  });
  const [p1, p2, p3] = game.players;

  // Attesi 30,00 € (60 fiches), ma ne contiamo solo 29,00 € (manca 1,00 € = -100 cent)
  const missingCounts = {
    [p1.id]: { cashOutCents: 400 }, // perde 6 €
    [p2.id]: { cashOutCents: 1000 }, // pari
    [p3.id]: { cashOutCents: 1500 } // vince 5 €
  };

  const previewRaw = computeClosingPreview(game, missingCounts, 'none');
  assert.equal(previewRaw.discrepancyCents, -100);
  assert.equal(previewRaw.isBalanced, false);

  // 1) Spalma in parti uguali (+34, +33, +33)
  const previewSplit = computeClosingPreview(game, missingCounts, 'split');
  assert.equal(previewSplit.isBalanced, true);
  assert.equal(
    previewSplit.playerRows.reduce((s, r) => s + r.netCents, 0),
    0
  );

  // 2) Abbuona a chi perde di più (Marco passa da -6,00 € a -5,00 €)
  const previewLeader = computeClosingPreview(game, missingCounts, 'leader');
  assert.equal(previewLeader.isBalanced, true);
  const marcoRow = previewLeader.playerRows.find((r) => r.name === 'Marco');
  assert.equal(marcoRow.netCents, -500);
  assert.equal(previewLeader.transfers.length, 1);
  assert.equal(previewLeader.transfers[0].amountCents, 500);
});

test('Undo ripristina perfettamente uscite anticipate e rebuy, e modalità colori calcola correttamente', () => {
  let game = createGame({
    playerNames: ['Anna', 'Sara', 'Teo'],
    config: { mode: 'colors', defaultBuyInCents: 1000, colors: DEFAULT_CHIP_COLORS }
  });

  const annaId = game.players[0].id;
  game = addRebuy(game, annaId, 500);
  assert.equal(game.players[0].buyInCents, 1500);

  const colorCounts = { white: 4, red: 3, green: 2 }; // 4*0.50 + 3*1.00 + 2*5.00 = 15,00 €
  const cents = colorCountsToCents(colorCounts, game.config.colors);
  assert.equal(cents, 1500);

  game = earlyExitPlayer(game, annaId, { cashOutCents: cents, cashOutColorCounts: colorCounts });
  assert.equal(game.players[0].status, 'exited');

  // Annulla uscita anticipata
  game = undoLastAction(game);
  assert.equal(game.players[0].status, 'active');
  assert.equal(game.players[0].cashOutCents, null);

  // Riapertura manuale dopo uscita
  game = earlyExitPlayer(game, annaId, { cashOutCents: 1200 });
  game = reopenExitedPlayer(game, annaId);
  assert.equal(game.players[0].status, 'active');

  assert.equal(parseEuroToCents('12,50 €'), 1250);
  assert.equal(formatCents(-1250, { showSign: true }), '-12,50 €');
  assert.equal(centsToChips(1000, { defaultBuyInCents: 1000, chipsPerBuyIn: 20 }), 20);
});

test('Gruppo predefinito dei 12 amici è presente e gestisce serata completa a 12 giocatori', () => {
  assert.deepEqual(DEFAULT_ROSTER, [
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
  ]);

  const game = createGame({ playerNames: DEFAULT_ROSTER });
  assert.equal(game.players.length, 12);
  assert.equal(getTableSummary(game).totalBankCents, 12000);
});
