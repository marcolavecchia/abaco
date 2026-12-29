import {
  DEFAULT_CHIP_COLORS,
  formatCents,
  formatChips,
  parseEuroToCents,
  parseChipCount,
  normalizeConfig,
  getSingleChipCents,
  chipsToCents,
  centsToChips,
  colorCountsToCents,
  createGame,
  addRebuy,
  addLatePlayer,
  removePlayerFromGame,
  earlyExitPlayer,
  reopenExitedPlayer,
  undoLastAction,
  getTableSummary,
  computeClosingPreview,
  finalizeGame,
  buildShareText,
  uid
} from './engine.js';

import {
  loadRoster,
  mergeIntoRoster,
  removeFromRoster,
  loadLastSetup,
  saveLastSetup,
  loadPresets,
  savePreset,
  deletePreset,
  loadActiveGame,
  saveActiveGame,
  loadHistory,
  archiveSettledGame,
  toggleTransferPaidInHistory,
  deleteHistoryEntry,
  clearAllHistory
} from './storage.js';

const CHIP_COLOR_CATALOG = [
  { name: 'Bianca', hex: '#f8fafc', rim: '#64748b', defaultCents: 50 },
  { name: 'Rossa', hex: '#dc2626', rim: '#fecaca', defaultCents: 100 },
  { name: 'Blu', hex: '#2563eb', rim: '#bfdbfe', defaultCents: 200 },
  { name: 'Verde', hex: '#16a34a', rim: '#bbf7d0', defaultCents: 500 },
  { name: 'Nera', hex: '#18181b', rim: '#fbbf24', defaultCents: 1000 },
  { name: 'Gialla', hex: '#eab308', rim: '#fef08a', defaultCents: 2000 },
  { name: 'Viola', hex: '#7c3aed', rim: '#ddd6fe', defaultCents: 2500 },
  { name: 'Arancio', hex: '#ea580c', rim: '#fed7aa', defaultCents: 5000 },
  { name: 'Bordeaux', hex: '#7f1d1d', rim: '#fca5a5', defaultCents: 10000 },
  { name: 'Azzurra', hex: '#0ea5e9', rim: '#bae6fd', defaultCents: 1500 },
  { name: 'Grigia', hex: '#6b7280', rim: '#e5e7eb', defaultCents: 25 },
  { name: 'Rosa', hex: '#ec4899', rim: '#fbcfe8', defaultCents: 300 },
  { name: 'Marrone', hex: '#78350f', rim: '#fcd34d', defaultCents: 500 },
  { name: 'Oro', hex: '#ca8a04', rim: '#fef08a', defaultCents: 10000 }
];

function colorKey(name) {
  return String(name || '').trim().toLocaleLowerCase('it-IT');
}

function findCatalogColor(name) {
  const key = colorKey(name);
  return CHIP_COLOR_CATALOG.find((c) => colorKey(c.name) === key) || null;
}

function isDuplicateColorName(colors, candidateName, ignoreIdx = -1) {
  const key = colorKey(candidateName);
  if (!key) return false;
  return colors.some((c, idx) => idx !== ignoreIdx && colorKey(c.name) === key);
}

/* ---------- Stato UI Applicazione ---------- */
const state = {
  tab: 'table', // 'table' | 'history'
  tableScreen: 'setup', // 'setup' | 'live' | 'closing' | 'summary'
  editingRoster: false,

  // Setup nuova serata (precaricato dall'ultima volta)
  roster: loadRoster(),
  presets: loadPresets(),
  setup: loadLastSetup(),

  // Partita attiva
  activeGame: loadActiveGame(),
  lastFlashedPlayerId: null,

  // Stato bozza per la schermata "Conti Finali"
  closingInputUnit: 'chips', // 'chips' | 'euros' (usato in modalità valore unico)
  closingDraft: {}, // { [playerId]: { cashOutCents, cashOutChips, cashOutColorCounts, rawText } }
  resolutionMode: 'none', // 'none' | 'split' | 'leader'

  // Serata visualizzata nel riepilogo saldi (appena chiusa o aperta dallo storico)
  viewingSettledGameId: null,

  // Storico
  history: loadHistory()
};

// Se c'è già una partita attiva salvata sul telefono, riprendi direttamente il tavolo live!
if (state.activeGame && state.activeGame.status === 'live') {
  state.tableScreen = 'live';
}

/* ---------- Riferimenti DOM ---------- */
const mainEl = document.getElementById('appMain');
const navTableBtn = document.getElementById('navTableBtn');
const navHistoryBtn = document.getElementById('navHistoryBtn');
const historyCountBadge = document.getElementById('historyCountBadge');
const brandHome = document.getElementById('brandHome');

const modalBackdrop = document.getElementById('modalBackdrop');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
const modalCloseBtn = document.getElementById('modalCloseBtn');
const toastContainer = document.getElementById('toastContainer');

/* ---------- Helpers Sicurezza HTML & SVG ---------- */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderChipSvg(hex = '#dc2626', rim = '#ffffff', size = 24) {
  return `
    <span class="mini-chip-svg" aria-hidden="true">
      <svg viewBox="0 0 36 36" width="${size}" height="${size}">
        <circle cx="18" cy="18" r="16" fill="${esc(hex)}" stroke="#111827" stroke-width="1.8" />
        <circle cx="18" cy="18" r="13.2" fill="none" stroke="${esc(rim)}" stroke-width="3.4" stroke-dasharray="4.5 9.3" />
        <circle cx="18" cy="18" r="8.8" fill="${esc(hex)}" stroke="${esc(rim)}" stroke-width="1.3" />
      </svg>
    </span>
  `;
}

function showToast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2400);
}

function openModal(title, htmlContent, onMount) {
  modalTitle.textContent = title;
  modalBody.innerHTML = htmlContent;
  modalBackdrop.hidden = false;
  if (typeof onMount === 'function') {
    onMount(modalBody);
  }
}

function closeModal() {
  modalBackdrop.hidden = true;
  modalBody.innerHTML = '';
}

modalCloseBtn.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modalBackdrop.hidden) closeModal();
});

/* ---------- Navigazione Principale ---------- */
function setTab(tab) {
  state.tab = tab;
  render(true);
}

navTableBtn.addEventListener('click', () => setTab('table'));
navHistoryBtn.addEventListener('click', () => setTab('history'));
brandHome.addEventListener('click', () => {
  state.tab = 'table';
  if (state.activeGame && state.activeGame.status === 'live') {
    state.tableScreen = 'live';
  } else {
    state.tableScreen = 'setup';
  }
  render();
});

function updateTopNav() {
  navTableBtn.classList.toggle('active', state.tab === 'table');
  navHistoryBtn.classList.toggle('active', state.tab === 'history');
  const count = state.history.length;
  if (count > 0) {
    historyCountBadge.hidden = false;
    historyCountBadge.textContent = String(count);
  } else {
    historyCountBadge.hidden = true;
  }
}

/* ---------- Persistenza rapida stato attivo ---------- */
function persistSetup() {
  state.setup = saveLastSetup(state.setup);
}

function persistActiveGame(game) {
  state.activeGame = game;
  saveActiveGame(game);
}

/* ==========================================================================
   SCHERMATA 1: CONFIGURAZIONE & AVVIO RAPIDO ("NUOVA SERATA")
   ========================================================================== */
function renderSetupScreen() {
  const { config, selectedPlayers, initialBuyInForAll } = state.setup;
  // Unisci roster e selezionati così i nomi dell'ultima serata sono sempre visibili
  const allKnownNames = [];
  const seen = new Set();
  for (const n of [...state.roster, ...selectedPlayers]) {
    const key = n.toLocaleLowerCase('it-IT');
    if (!seen.has(key)) {
      seen.add(key);
      allKnownNames.push(n);
    }
  }
  const selectedSet = new Set(selectedPlayers.map((n) => n.toLocaleLowerCase('it-IT')));

  const unitCents = getSingleChipCents(config);
  const startPotCents = initialBuyInForAll ? selectedPlayers.length * config.defaultBuyInCents : 0;

  mainEl.innerHTML = `
    <!-- Preset salvati -->
    <section class="felt-box">
      <div class="section-heading">
        <h2 class="section-title">Configurazioni Rapide</h2>
      </div>
      <div class="preset-strip">
        ${state.presets
          .map(
            (p) => `
          <button type="button" class="preset-pill" data-apply-preset="${esc(p.id)}">
            ${renderChipSvg('#c81e1e', '#f5d061', 16)}
            <span>${esc(p.name)}</span>
            ${
              !p.id.startsWith('preset_std_') && !p.id.startsWith('preset_colori_')
                ? `<span class="preset-del" data-del-preset="${esc(p.id)}" title="Elimina preset">✕</span>`
                : ''
            }
          </button>
        `
          )
          .join('')}
        <button type="button" class="preset-pill save-preset-btn" id="openSavePresetBtn">
          + Salva attuale
        </button>
      </div>
    </section>

    <!-- Giocatori -->
    <section class="felt-box">
      <div class="section-heading">
        <h2 class="section-title">Chi gioca stasera? (${selectedPlayers.length})</h2>
        ${
          allKnownNames.length > 0
            ? `<div style="display:inline-flex;gap:6px;flex-wrap:wrap;">
                 <button type="button" class="btn btn-sm btn-outline-light" id="selectAllRosterBtn" style="padding:5px 9px;font-size:0.77rem;">
                   Tutti
                 </button>
                 <button type="button" class="btn btn-sm btn-outline-light" id="clearSelectedRosterBtn" style="padding:5px 9px;font-size:0.77rem;">
                   Nessuno
                 </button>
                 <button type="button" class="btn btn-sm btn-outline-light" id="toggleEditRosterBtn" style="padding:5px 9px;font-size:0.77rem;">
                   ${state.editingRoster ? 'Fine modifica' : 'Gestisci'}
                 </button>
               </div>`
            : ''
        }
      </div>

      <form id="addRosterPlayerForm" class="add-player-row" autocomplete="off">
        <input
          type="text"
          id="newPlayerInput"
          class="input-field input-on-felt"
          placeholder="Scrivi un nome (es. Marco)"
        />
        <button type="submit" id="addRosterPlayerBtn" class="btn btn-gold" disabled>Aggiungi</button>
      </form>

      ${
        allKnownNames.length === 0
          ? `<div class="helper-text" style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.08);border:1px dashed rgba(240,201,92,0.45);">
               <strong>Prima volta qui?</strong><br/>
               Scrivi il nome di un giocatore qui sopra (oppure più nomi separati da virgola, es. <em>Marco, Luca, Anna</em>) e poi tocca <strong>Aggiungi</strong>. Resteranno salvati sul tuo telefono per le prossime serate!
             </div>`
          : `
            <div class="roster-grid">
              ${allKnownNames
                .map((name) => {
                  const isSel = selectedSet.has(name.toLocaleLowerCase('it-IT'));
                  return `
                    <button
                      type="button"
                      class="player-chip-toggle ${isSel ? 'selected' : ''}"
                      data-toggle-player="${esc(name)}"
                    >
                      <span class="player-chip-check">${isSel ? '✓' : '+'}</span>
                      <span>${esc(name)}</span>
                      ${
                        state.editingRoster
                          ? `<span class="player-chip-remove" data-remove-roster="${esc(name)}" title="Rimuovi dalla memoria">✕</span>`
                          : ''
                      }
                    </button>
                  `;
                })
                .join('')}
            </div>
            <p class="helper-text">Tocca i nomi per accendere o spegnere chi è presente stasera.</p>
          `
      }
    </section>

    <!-- Regole Fiches & Quota -->
    <section class="felt-box">
      <div class="section-heading">
        <h2 class="section-title">Fiches &amp; Quota Ingresso</h2>
      </div>

      <div class="field-group" style="margin-bottom: 12px;">
        <span class="field-label">Tipo di fiches</span>
        <div class="segmented">
          <button
            type="button"
            class="seg-btn ${config.mode === 'uniform' ? 'active' : ''}"
            data-set-mode="uniform"
          >
            Tutte stesso valore
          </button>
          <button
            type="button"
            class="seg-btn ${config.mode === 'colors' ? 'active' : ''}"
            data-set-mode="colors"
          >
            Valore per colore
          </button>
        </div>
      </div>

      <div class="config-grid">
        <div class="field-group">
          <label class="field-label" for="buyInEuroInput">Quota iniziale / Tasto rapido (€)</label>
          <input
            type="text"
            inputmode="decimal"
            id="buyInEuroInput"
            class="input-field input-on-felt"
            value="${esc((config.defaultBuyInCents / 100).toString().replace('.', ','))}"
          />
        </div>

        ${
          config.mode === 'uniform'
            ? `
          <div class="field-group">
            <label class="field-label" for="chipsPerBuyInInput">
              Fiches date per ${formatCents(config.defaultBuyInCents)}
            </label>
            <input
              type="text"
              inputmode="decimal"
              id="chipsPerBuyInInput"
              class="input-field input-on-felt"
              value="${esc(formatChips(config.chipsPerBuyIn))}"
            />
          </div>
        `
            : `
          <div class="field-group">
            <label class="field-label" for="quickRebuyInput">Tasto rapido ricarica (€)</label>
            <input
              type="text"
              inputmode="decimal"
              id="quickRebuyInput"
              class="input-field input-on-felt"
              value="${esc((config.quickRebuyCents / 100).toString().replace('.', ','))}"
            />
          </div>
        `
        }
      </div>

      ${
        config.mode === 'uniform'
          ? `
        <div class="unit-value-banner">
          <span>Valore singola fiche</span>
          <strong>1 fiche = ${formatCents(unitCents)}</strong>
        </div>
      `
          : `
        <div class="color-config-list">
          ${config.colors
            .map((col, idx) => {
              const inCatalog = findCatalogColor(col.name);
              const optionsHtml = [
                ...(!inCatalog
                  ? `<option value="${esc(col.name)}" selected>${esc(col.name)} (personalizzato)</option>`
                  : ''),
                ...CHIP_COLOR_CATALOG.map((cat) => {
                  const isCurrent = colorKey(cat.name) === colorKey(col.name);
                  const usedElsewhere = isDuplicateColorName(config.colors, cat.name, idx);
                  return `<option value="${esc(cat.name)}" ${isCurrent ? 'selected' : ''} ${
                    usedElsewhere ? 'disabled' : ''
                  }>${esc(cat.name)}${usedElsewhere ? ' (già presente)' : ''}</option>`;
                }),
                `<option value="__custom__">Personalizzato...</option>`
              ].join('');

              return `
            <div class="color-config-row">
              ${renderChipSvg(col.hex, col.rim, 26)}
              <select
                class="input-field"
                style="padding: 6px 8px; font-size: 0.88rem;"
                data-color-select="${idx}"
                aria-label="Colore fiche"
              >
                ${optionsHtml}
              </select>
              <input
                type="text"
                inputmode="decimal"
                class="input-field"
                style="padding: 6px 9px; font-size: 0.88rem;"
                value="${esc((col.valueCents / 100).toFixed(2).replace('.', ','))}"
                data-color-val="${idx}"
                aria-label="Valore in euro"
              />
              ${
                config.colors.length > 1
                  ? `<button type="button" class="icon-close-btn" style="width:28px;height:28px;" data-del-color="${idx}" title="Rimuovi colore">✕</button>`
                  : `<span></span>`
              }
            </div>
          `;
            })
            .join('')}
          <button type="button" class="btn btn-sm btn-outline-light" id="addColorRowBtn" style="align-self: flex-start;">
            + Aggiungi colore fiche
          </button>
        </div>
      `
      }

      <label class="switch-row" style="margin-top: 10px; cursor: pointer;">
        <span style="font-size: 0.9rem; font-weight: 700;">
          Assegna subito ${formatCents(config.defaultBuyInCents)} iniziali a tutti
        </span>
        <input
          type="checkbox"
          id="initialBuyInToggle"
          class="toggle-checkbox"
          ${initialBuyInForAll ? 'checked' : ''}
        />
      </label>
    </section>

    <button
      type="button"
      id="startGameBtn"
      class="btn btn-gold btn-lg"
      ${selectedPlayers.length < 2 ? 'disabled' : ''}
    >
      ${
        selectedPlayers.length < 2
          ? 'Seleziona almeno 2 giocatori'
          : `Inizia Serata (${selectedPlayers.length} giocatori${startPotCents > 0 ? ` · ${formatCents(startPotCents)}` : ''})`
      }
    </button>
  `;

  bindSetupEvents();
}

function bindSetupEvents() {
  // Aggiunta nomi (supporta anche lista separata da virgola: "A, B, C")
  const form = document.getElementById('addRosterPlayerForm');
  const input = document.getElementById('newPlayerInput');
  const addBtn = document.getElementById('addRosterPlayerBtn');

  function syncAddButton() {
    if (!addBtn || !input) return;
    const hasName = input.value
      .split(',')
      .some((part) => part.trim().length > 0);
    addBtn.disabled = !hasName;
  }

  syncAddButton();
  input?.addEventListener('input', syncAddButton);

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) return;
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    state.roster = mergeIntoRoster(parts);
    const currentLower = new Set(state.setup.selectedPlayers.map((n) => n.toLocaleLowerCase('it-IT')));
    for (const p of parts) {
      if (!currentLower.has(p.toLocaleLowerCase('it-IT'))) {
        state.setup.selectedPlayers.push(p);
        currentLower.add(p.toLocaleLowerCase('it-IT'));
      }
    }
    persistSetup();
    render();
    document.getElementById('newPlayerInput')?.focus();
  });

  // Toggle gestione rubrica
  document.getElementById('toggleEditRosterBtn')?.addEventListener('click', () => {
    state.editingRoster = !state.editingRoster;
    render();
  });

  // Seleziona tutti / Nessuno
  document.getElementById('selectAllRosterBtn')?.addEventListener('click', () => {
    const all = [];
    const seen = new Set();
    for (const n of [...state.roster, ...state.setup.selectedPlayers]) {
      const k = n.toLocaleLowerCase('it-IT');
      if (!seen.has(k)) {
        seen.add(k);
        all.push(n);
      }
    }
    state.setup.selectedPlayers = all;
    persistSetup();
    render();
  });

  document.getElementById('clearSelectedRosterBtn')?.addEventListener('click', () => {
    state.setup.selectedPlayers = [];
    persistSetup();
    render();
  });

  // Selezione / Rimozione giocatori
  mainEl.querySelectorAll('[data-toggle-player]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const remTarget = e.target.closest('[data-remove-roster]');
      if (remTarget) {
        const nameToDel = remTarget.getAttribute('data-remove-roster');
        state.roster = removeFromRoster(nameToDel);
        state.setup.selectedPlayers = state.setup.selectedPlayers.filter(
          (n) => n.toLocaleLowerCase('it-IT') !== nameToDel.toLocaleLowerCase('it-IT')
        );
        persistSetup();
        render();
        return;
      }

      const name = btn.getAttribute('data-toggle-player');
      const key = name.toLocaleLowerCase('it-IT');
      const exists = state.setup.selectedPlayers.some((n) => n.toLocaleLowerCase('it-IT') === key);
      if (exists) {
        state.setup.selectedPlayers = state.setup.selectedPlayers.filter(
          (n) => n.toLocaleLowerCase('it-IT') !== key
        );
      } else {
        state.setup.selectedPlayers.push(name);
      }
      persistSetup();
      render();
    });
  });

  // Cambio modalità fiches
  mainEl.querySelectorAll('[data-set-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.setup.config.mode = btn.getAttribute('data-set-mode');
      persistSetup();
      render();
    });
  });

  // Quota iniziale (€)
  document.getElementById('buyInEuroInput')?.addEventListener('change', (e) => {
    const cents = parseEuroToCents(e.target.value, { allowZero: false });
    if (cents && cents >= 50) {
      state.setup.config.defaultBuyInCents = cents;
      state.setup.config.quickRebuyCents = cents;
      persistSetup();
    }
    render();
  });

  // Fiches per quota
  document.getElementById('chipsPerBuyInInput')?.addEventListener('change', (e) => {
    const count = parseChipCount(e.target.value, { allowZero: false });
    if (count && count >= 1) {
      state.setup.config.chipsPerBuyIn = count;
      persistSetup();
    }
    render();
  });

  // Quick rebuy in modalità colori
  document.getElementById('quickRebuyInput')?.addEventListener('change', (e) => {
    const cents = parseEuroToCents(e.target.value, { allowZero: false });
    if (cents && cents >= 50) {
      state.setup.config.quickRebuyCents = cents;
      persistSetup();
    }
    render();
  });

  // Selezione colore fiche (senza duplicati + supporto colore personalizzato)
  mainEl.querySelectorAll('[data-color-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const idx = Number(sel.getAttribute('data-color-select'));
      const current = state.setup.config.colors[idx];
      if (!current) return;
      const chosen = sel.value;

      if (chosen === '__custom__') {
        openColorModal({ editIdx: idx });
        render();
        return;
      }

      if (isDuplicateColorName(state.setup.config.colors, chosen, idx)) {
        showToast(`Il colore "${chosen}" è già presente!`);
        render();
        return;
      }

      const preset = findCatalogColor(chosen);
      if (preset) {
        current.name = preset.name;
        current.hex = preset.hex;
        current.rim = preset.rim;
        persistSetup();
      }
      render();
    });
  });

  mainEl.querySelectorAll('[data-color-val]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.getAttribute('data-color-val'));
      const cents = parseEuroToCents(inp.value, { allowZero: false });
      if (cents && state.setup.config.colors[idx]) {
        state.setup.config.colors[idx].valueCents = cents;
        persistSetup();
      }
      render();
    });
  });

  mainEl.querySelectorAll('[data-del-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-del-color'));
      state.setup.config.colors.splice(idx, 1);
      persistSetup();
      render();
    });
  });

  document.getElementById('addColorRowBtn')?.addEventListener('click', () => {
    openColorModal({ editIdx: null });
  });

  // Switch giro iniziale automatico
  document.getElementById('initialBuyInToggle')?.addEventListener('change', (e) => {
    state.setup.initialBuyInForAll = e.target.checked;
    persistSetup();
    render();
  });

  // Applica o elimina preset
  mainEl.querySelectorAll('[data-apply-preset]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del-preset]');
      if (del) {
        const presetId = del.getAttribute('data-del-preset');
        state.presets = deletePreset(presetId);
        showToast('Configurazione rimossa');
        render();
        return;
      }
      const presetId = btn.getAttribute('data-apply-preset');
      const found = state.presets.find((p) => p.id === presetId);
      if (!found) return;
      state.setup.config = normalizeConfig(found.config);
      state.setup.initialBuyInForAll = found.initialBuyInForAll !== false;
      if (Array.isArray(found.selectedPlayers) && found.selectedPlayers.length > 0) {
        state.setup.selectedPlayers = [...found.selectedPlayers];
        state.roster = mergeIntoRoster(found.selectedPlayers);
      }
      persistSetup();
      showToast(`Applicato: ${found.name}`);
      render();
    });
  });

  // Salva nuovo preset
  document.getElementById('openSavePresetBtn')?.addEventListener('click', () => {
    openModal(
      'Salva Configurazione Predefinita',
      `
        <form id="savePresetForm" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field-group">
            <label class="field-label-dark" for="presetNameInput">Nome configurazione</label>
            <input
              type="text"
              id="presetNameInput"
              class="input-field"
              placeholder="Es. Poker Venerdì 10€"
              required
            />
          </div>
          <label class="switch-row" style="cursor:pointer;">
            <span style="font-size:0.9rem;font-weight:700;">Includi anche i giocatori selezionati (${state.setup.selectedPlayers.length})</span>
            <input type="checkbox" id="presetIncludePlayers" class="toggle-checkbox" checked />
          </label>
          <button type="submit" class="btn btn-green btn-lg">Salva Preset</button>
        </form>
      `,
      (container) => {
        const nameInp = container.querySelector('#presetNameInput');
        nameInp?.focus();
        container.querySelector('#savePresetForm')?.addEventListener('submit', (ev) => {
          ev.preventDefault();
          const name = nameInp.value.trim();
          if (!name) return;
          const incPlayers = container.querySelector('#presetIncludePlayers').checked;
          state.presets = savePreset({
            name,
            config: state.setup.config,
            initialBuyInForAll: state.setup.initialBuyInForAll,
            selectedPlayers: incPlayers ? state.setup.selectedPlayers : null
          });
          closeModal();
          showToast('Configurazione salvata!');
          render();
        });
      }
    );
  });

  // Avvia Serata!
  document.getElementById('startGameBtn')?.addEventListener('click', () => {
    try {
      const game = createGame({
        playerNames: state.setup.selectedPlayers,
        config: state.setup.config,
        initialBuyInForAll: state.setup.initialBuyInForAll
      });
      state.roster = mergeIntoRoster(state.setup.selectedPlayers);
      persistSetup();
      persistActiveGame(game);
      state.closingDraft = {};
      state.resolutionMode = 'none';
      state.tableScreen = 'live';
      render();
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* ==========================================================================
   SCHERMATA 2: TAVOLO LIVE (DURANTE LA PARTITA)
   ========================================================================== */
function renderLiveScreen() {
  const game = state.activeGame;
  if (!game) {
    state.tableScreen = 'setup';
    renderSetupScreen();
    return;
  }

  const summary = getTableSummary(game);
  const activePlayers = game.players.filter((p) => p.status === 'active');
  const exitedPlayers = game.players.filter((p) => p.status === 'exited');
  const quickCents = game.config.quickRebuyCents || game.config.defaultBuyInCents;
  const canUndo = Array.isArray(game.undoStack) && game.undoStack.length > 0;

  mainEl.innerHTML = `
    <!-- Cruscotto Banca -->
    <section class="bank-hud">
      <div class="bank-hud-grid">
        <div>
          <div class="hud-label">In gioco sul tavolo</div>
          <div class="hud-main-value">${formatCents(summary.expectedOnTableCents)}</div>
          <div class="hud-sub">
            ${
              game.config.mode === 'uniform'
                ? `${formatChips(summary.expectedOnTableChips)} fiches attese`
                : `${summary.activeCount} giocatori al tavolo`
            }
          </div>
        </div>
        <div class="hud-secondary">
          <div class="hud-label">Banca Totale</div>
          <div class="hud-sec-value">${formatCents(summary.totalBankCents)}</div>
          <div class="hud-sub">
            ${
              game.config.mode === 'uniform'
                ? `1 fiche = ${formatCents(getSingleChipCents(game.config))}`
                : 'Fiches a colori'
            }
          </div>
        </div>
      </div>

      <div class="hud-actions">
        <button type="button" class="btn btn-sm btn-outline-light" id="addLatePlayerBtn">
          + Nuovo giocatore
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline-light"
          id="undoActionBtn"
          ${canUndo ? '' : 'disabled'}
        >
          ↩ Annulla mossa
        </button>
      </div>
    </section>

    <!-- Lista Giocatori Attivi -->
    <section>
      <div class="section-heading">
        <h2 class="section-title">Giocatori al Tavolo (${activePlayers.length})</h2>
      </div>
      <div class="players-stack">
        ${activePlayers
          .map((p) => {
            const chipsEquiv =
              game.config.mode === 'uniform'
                ? `${formatChips(centsToChips(p.buyInCents, game.config))} fiches · `
                : '';
            const flashClass = state.lastFlashedPlayerId === p.id ? 'flash' : '';
            return `
              <article class="live-player-card ${flashClass}">
                <div class="live-player-top">
                  <div>
                    <h3 class="player-name-black">${esc(p.name)}</h3>
                    <div class="player-meta">${chipsEquiv}${p.buyInCount} ${p.buyInCount === 1 ? 'ingresso' : 'ingressi'}</div>
                  </div>
                  <div class="player-buyin-box">
                    <span class="player-buyin-label">Preso</span>
                    <span class="player-buyin-amount">${formatCents(p.buyInCents)}</span>
                  </div>
                </div>
                <div class="live-player-actions">
                  <button
                    type="button"
                    class="btn btn-quick-rebuy"
                    data-quick-rebuy="${esc(p.id)}"
                  >
                    +${formatCents(quickCents)}
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-dark btn-sm"
                    data-custom-rebuy="${esc(p.id)}"
                  >
                    + Altro
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-dark btn-sm"
                    data-early-exit="${esc(p.id)}"
                    ${activePlayers.length <= 1 ? 'disabled title="Ultimo giocatore al tavolo"' : ''}
                  >
                    Esce prima
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    </section>

    <!-- Giocatori Usciti Prima (es. A) -->
    ${
      exitedPlayers.length > 0
        ? `
      <section>
        <div class="section-heading">
          <h2 class="section-title">Già Usciti · Saldo Bloccato (${exitedPlayers.length})</h2>
        </div>
        <div class="players-stack">
          ${exitedPlayers
            .map((p) => {
              const net = (p.cashOutCents || 0) - p.buyInCents;
              const pillClass = net > 0 ? 'positive' : net < 0 ? 'negative' : 'even';
              const caption = net > 0 ? 'Deve ricevere' : net < 0 ? 'Deve dare' : 'In pari';
              const chipDetail =
                game.config.mode === 'uniform' && p.cashOutChips !== null
                  ? ` (${formatChips(p.cashOutChips)} fiches)`
                  : '';
              return `
                <article class="exited-card">
                  <div>
                    <h3 class="player-name-black" style="font-size:1.05rem;">${esc(p.name)}</h3>
                    <div class="player-meta">
                      Preso ${formatCents(p.buyInCents)} → Fine ${formatCents(p.cashOutCents || 0)}${chipDetail}
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm btn-outline-dark"
                      style="margin-top:7px;padding:4px 9px;font-size:0.75rem;"
                      data-reopen-player="${esc(p.id)}"
                    >
                      Riapri / Modifica
                    </button>
                  </div>
                  <div class="net-pill ${pillClass}">
                    <span class="net-pill-amount">${formatCents(net, { showSign: true })}</span>
                    <span class="net-pill-caption">${caption}</span>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <!-- Cronologia mosse -->
    <details class="events-details">
      <summary>
        <span>Mosse: ${esc(game.events[0]?.text || 'Partita avviata')}</span>
        <span style="color:var(--gold);margin-left:8px;">Tutte (${game.events.length}) ▾</span>
      </summary>
      <ul class="events-list">
        ${game.events
          .map(
            (ev) => `
          <li>
            <span class="ev-time">${esc(ev.time)}</span>
            <span>${esc(ev.text)}</span>
          </li>
        `
          )
          .join('')}
      </ul>
    </details>

    <!-- Chiusura serata -->
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:4px;">
      <button type="button" class="btn btn-gold btn-lg" id="goToClosingBtn">
        Fine Partita · Conta Fiches e Saldi
      </button>
      <button
        type="button"
        class="btn btn-sm btn-outline-light"
        id="abortGameBtn"
        style="align-self:center;opacity:0.8;"
      >
        Annulla ed elimina serata in corso
      </button>
    </div>
  `;

  state.lastFlashedPlayerId = null;
  bindLiveEvents();
}

function bindLiveEvents() {
  const game = state.activeGame;
  const quickCents = game.config.quickRebuyCents || game.config.defaultBuyInCents;

  // 1-Tap Quick Rebuy (+10,00 €)
  mainEl.querySelectorAll('[data-quick-rebuy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-quick-rebuy');
      const player = game.players.find((p) => p.id === playerId);
      const updated = addRebuy(game, playerId, quickCents);
      state.lastFlashedPlayerId = playerId;
      persistActiveGame(updated);
      showToast(`${player?.name}: +${formatCents(quickCents)}`);
      render();
    });
  });

  // Custom Rebuy / Correzione / Rimozione giocatore
  mainEl.querySelectorAll('[data-custom-rebuy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-custom-rebuy');
      openCustomRebuyModal(playerId);
    });
  });

  // Uscita Anticipata (Cash-out anticipato es. A)
  mainEl.querySelectorAll('[data-early-exit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-early-exit');
      openEarlyExitModal(playerId);
    });
  });

  // Riapri giocatore uscito
  mainEl.querySelectorAll('[data-reopen-player]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const playerId = btn.getAttribute('data-reopen-player');
      const updated = reopenExitedPlayer(game, playerId);
      persistActiveGame(updated);
      showToast('Giocatore rimesso al tavolo');
      render();
    });
  });

  // Aggiungi giocatore a partita iniziata (es. arriva D)
  document.getElementById('addLatePlayerBtn')?.addEventListener('click', openLatePlayerModal);

  // Annulla ultima mossa
  document.getElementById('undoActionBtn')?.addEventListener('click', () => {
    const updated = undoLastAction(game);
    persistActiveGame(updated);
    showToast('Ultima mossa annullata');
    render();
  });

  // Vai a Conti Finali
  document.getElementById('goToClosingBtn')?.addEventListener('click', () => {
    state.closingInputUnit = game.config.mode === 'uniform' ? 'chips' : 'euros';
    state.tableScreen = 'closing';
    render(true);
  });

  // Annulla partita di prova
  document.getElementById('abortGameBtn')?.addEventListener('click', () => {
    openModal(
      'Annullare la serata in corso?',
      `
        <p style="margin:0 0 14px;color:var(--ink-muted);font-weight:600;">
          Tutti i dati della partita attuale verranno scartati senza salvarli nello storico.
        </p>
        <div class="action-row-2">
          <button type="button" class="btn btn-outline-dark" id="cancelAbortBtn">No, continua</button>
          <button type="button" class="btn btn-danger-soft" id="confirmAbortBtn">Sì, annulla serata</button>
        </div>
      `,
      (box) => {
        box.querySelector('#cancelAbortBtn')?.addEventListener('click', closeModal);
        box.querySelector('#confirmAbortBtn')?.addEventListener('click', () => {
          persistActiveGame(null);
          state.tableScreen = 'setup';
          closeModal();
          render();
        });
      }
    );
  });
}

function openColorModal({ editIdx = null } = {}) {
  const colors = state.setup.config.colors;
  const isEditing = editIdx !== null && colors[editIdx];
  const existing = isEditing ? colors[editIdx] : null;
  const available = CHIP_COLOR_CATALOG.filter((cat) => !isDuplicateColorName(colors, cat.name, editIdx ?? -1));
  const startAsCustom = isEditing || available.length === 0;
  let selectedChoice = startAsCustom ? '__custom__' : available[0].name;
  let customName = existing ? existing.name : '';
  let customHex = existing ? existing.hex : '#7f1d1d';
  let valueStr = existing
    ? (existing.valueCents / 100).toFixed(2).replace('.', ',')
    : available[0]
      ? (available[0].defaultCents / 100).toFixed(2).replace('.', ',')
      : '20,00';

  function renderColorModal() {
    const preset = selectedChoice !== '__custom__' ? findCatalogColor(selectedChoice) : null;
    const previewHex = preset ? preset.hex : customHex;
    const previewRim = preset ? preset.rim : '#fde68a';

    const selectOptions = [
      ...available.map(
        (cat) =>
          `<option value="${esc(cat.name)}" ${selectedChoice === cat.name ? 'selected' : ''}>${esc(cat.name)}</option>`
      ),
      `<option value="__custom__" ${selectedChoice === '__custom__' ? 'selected' : ''}>Colore personalizzato...</option>`
    ].join('');

    openModal(
      isEditing ? 'Colore personalizzato fiche' : 'Aggiungi colore fiche',
      `
        <form id="colorModalForm" style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;align-items:center;gap:12px;padding:10px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;">
            <span id="colorPreviewChip">${renderChipSvg(previewHex, previewRim, 38)}</span>
            <div style="font-size:0.88rem;color:var(--ink-muted);font-weight:700;">
              Anteprima fiche
              <div id="colorPreviewLabel" style="font-size:1rem;color:var(--ink-black);font-weight:900;">
                ${esc(preset ? preset.name : customName || 'Nuovo colore')}
              </div>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label-dark" for="colorChoiceSelect">Scegli colore</label>
            <select id="colorChoiceSelect" class="input-field">${selectOptions}</select>
          </div>

          <div id="customColorFields" style="display:${selectedChoice === '__custom__' ? 'flex' : 'none'};flex-direction:column;gap:10px;">
            <div class="field-group">
              <label class="field-label-dark" for="customColorNameInput">Nome colore</label>
              <input
                type="text"
                id="customColorNameInput"
                class="input-field"
                placeholder="Es. Bordeaux, Smeraldo..."
                value="${esc(customName)}"
              />
            </div>
            <div class="field-group">
              <label class="field-label-dark" for="customColorHexInput">Tonalità</label>
              <input
                type="color"
                id="customColorHexInput"
                value="${esc(customHex)}"
                style="width:100%;height:42px;border:1.5px solid #cbd5e1;border-radius:10px;padding:2px;background:#fff;cursor:pointer;"
              />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label-dark" for="colorValueInput">Valore singola fiche (€)</label>
            <input
              type="text"
              inputmode="decimal"
              id="colorValueInput"
              class="input-field"
              value="${esc(valueStr)}"
              required
            />
          </div>

          <button type="submit" class="btn btn-green btn-lg">
            ${isEditing ? 'Salva colore' : 'Aggiungi colore'}
          </button>
        </form>
      `,
      (box) => {
        const sel = box.querySelector('#colorChoiceSelect');
        const valInp = box.querySelector('#colorValueInput');
        const nameInp = box.querySelector('#customColorNameInput');
        const hexInp = box.querySelector('#customColorHexInput');

        sel?.addEventListener('change', () => {
          selectedChoice = sel.value;
          const cat = findCatalogColor(selectedChoice);
          if (cat) {
            valueStr = (cat.defaultCents / 100).toFixed(2).replace('.', ',');
          } else {
            valueStr = valInp.value || valueStr;
          }
          renderColorModal();
        });

        nameInp?.addEventListener('input', () => {
          customName = nameInp.value;
          const lbl = box.querySelector('#colorPreviewLabel');
          if (lbl) lbl.textContent = customName.trim() || 'Nuovo colore';
        });

        hexInp?.addEventListener('input', () => {
          customHex = hexInp.value;
          const chip = box.querySelector('#colorPreviewChip');
          if (chip) chip.innerHTML = renderChipSvg(customHex, '#fde68a', 38);
        });

        valInp?.addEventListener('input', () => {
          valueStr = valInp.value;
        });

        box.querySelector('#colorModalForm')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const cents = parseEuroToCents(valInp.value, { allowZero: false });
          if (!cents || cents < 1) {
            showToast('Inserisci un valore valido in euro');
            return;
          }

          let finalName = '';
          let finalHex = '';
          let finalRim = '#fde68a';

          if (selectedChoice === '__custom__') {
            finalName = (nameInp?.value || '').trim();
            if (!finalName) {
              showToast('Scrivi il nome del colore');
              nameInp?.focus();
              return;
            }
            finalHex = hexInp?.value || '#7f1d1d';
            const catalogMatch = findCatalogColor(finalName);
            if (catalogMatch) {
              finalRim = catalogMatch.rim;
            }
          } else {
            const cat = findCatalogColor(selectedChoice);
            if (!cat) return;
            finalName = cat.name;
            finalHex = cat.hex;
            finalRim = cat.rim;
          }

          if (isDuplicateColorName(colors, finalName, editIdx ?? -1)) {
            showToast(`Il colore "${finalName}" è già presente!`);
            return;
          }

          if (isEditing) {
            colors[editIdx] = {
              ...colors[editIdx],
              name: finalName,
              hex: finalHex,
              rim: finalRim,
              valueCents: cents
            };
          } else {
            colors.push({
              id: uid('col'),
              name: finalName,
              hex: finalHex,
              rim: finalRim,
              valueCents: cents
            });
          }

          persistSetup();
          closeModal();
          showToast(isEditing ? `Aggiornato: ${finalName}` : `Aggiunto: ${finalName}`);
          render();
        });
      }
    );
  }

  renderColorModal();
}

function openCustomRebuyModal(playerId) {
  const game = state.activeGame;
  const player = game.players.find((p) => p.id === playerId);
  if (!player) return;

  const quickOptions = [500, 1000, 1500, 2000];
  let actionMode = 'add'; // 'add' | 'sub'
  let draftAmount = '';

  function renderRebuyModal() {
    const isSub = actionMode === 'sub';
    const signSymbol = isSub ? '−' : '+';
    const btnClass = isSub ? 'btn-danger-soft' : 'btn-green';

    openModal(
      `Ricarica o Correggi · ${player.name}`,
      `
        <div style="margin-bottom:12px;font-size:0.9rem;color:var(--ink-muted);font-weight:700;">
          Preso finora: <strong style="color:var(--ink-black);">${formatCents(player.buyInCents)}</strong>
        </div>

        <div class="segmented segmented-dark" style="margin-bottom:12px;">
          <button
            type="button"
            class="seg-btn ${!isSub ? 'active' : ''}"
            data-rebuy-mode="add"
            style="${!isSub ? 'color:var(--win-green);' : ''}"
          >
            + Aggiungi
          </button>
          <button
            type="button"
            class="seg-btn ${isSub ? 'active' : ''}"
            data-rebuy-mode="sub"
            style="${isSub ? 'color:var(--loss-red);' : ''}"
          >
            − Togli / Correggi
          </button>
        </div>

        <div class="field-label-dark" style="margin-bottom:6px;">
          ${isSub ? 'Quanto togliere rapidamente' : 'Tagli rapidi da aggiungere'}
        </div>
        <div class="quick-amounts-grid">
          ${quickOptions
            .map(
              (c) => `
            <button type="button" class="btn ${btnClass} btn-sm" data-fast-apply="${c}">
              ${signSymbol}${c / 100} €
            </button>
          `
            )
            .join('')}
        </div>

        <form id="customAmountForm" style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          <div class="field-group">
            <label class="field-label-dark" for="freeEuroInput">
              ${isSub ? 'Importo da togliere (€, senza scrivere il meno)' : 'Importo personalizzato da aggiungere (€)'}
            </label>
            <input
              type="text"
              inputmode="decimal"
              id="freeEuroInput"
              class="input-field"
              placeholder="Es. 5 oppure 15"
              value="${esc(draftAmount)}"
            />
          </div>
          <button type="submit" class="btn ${btnClass} btn-lg">
            ${isSub ? '− Togli importo' : '+ Aggiungi importo'}
          </button>
        </form>

        ${
          game.players.length > 2
            ? `
          <div style="margin-top:16px;padding-top:12px;border-top:1px solid #e5e7eb;text-align:center;">
            <button type="button" class="btn btn-sm btn-danger-soft" id="removePlayerBtn">
              Rimuovi ${esc(player.name)} dal tavolo
            </button>
          </div>
        `
            : ''
        }
      `,
      (box) => {
        const freeInput = box.querySelector('#freeEuroInput');

        box.querySelectorAll('[data-rebuy-mode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            actionMode = btn.getAttribute('data-rebuy-mode');
            draftAmount = freeInput?.value || '';
            renderRebuyModal();
          });
        });

        freeInput?.addEventListener('input', () => {
          draftAmount = freeInput.value;
        });

        box.querySelectorAll('[data-fast-apply]').forEach((b) => {
          b.addEventListener('click', () => {
            const absCents = Number(b.getAttribute('data-fast-apply'));
            const delta = actionMode === 'sub' ? -absCents : absCents;
            try {
              const updated = addRebuy(game, playerId, delta);
              state.lastFlashedPlayerId = playerId;
              persistActiveGame(updated);
              closeModal();
              showToast(`${player.name}: ${formatCents(delta, { showSign: true })}`);
              render();
            } catch (err) {
              showToast(err.message);
            }
          });
        });

        box.querySelector('#customAmountForm')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const raw = freeInput?.value || '';
          const parsed = parseEuroToCents(raw, { allowZero: false, allowNegative: true });
          if (parsed === null) {
            showToast('Inserisci un importo valido in euro');
            return;
          }
          const delta = actionMode === 'sub' ? -Math.abs(parsed) : parsed;
          try {
            const updated = addRebuy(game, playerId, delta);
            state.lastFlashedPlayerId = playerId;
            persistActiveGame(updated);
            closeModal();
            showToast(`${player.name}: ${formatCents(delta, { showSign: true })}`);
            render();
          } catch (err) {
            showToast(err.message);
          }
        });

        box.querySelector('#removePlayerBtn')?.addEventListener('click', () => {
          try {
            const updated = removePlayerFromGame(game, playerId);
            persistActiveGame(updated);
            closeModal();
            showToast(`${player.name} rimosso`);
            render();
          } catch (err) {
            showToast(err.message);
          }
        });
      }
    );
  }

  renderRebuyModal();
}

function openLatePlayerModal() {
  const game = state.activeGame;
  const existingSet = new Set(game.players.map((p) => p.name.toLocaleLowerCase('it-IT')));
  const availableFromRoster = state.roster.filter((n) => !existingSet.has(n.toLocaleLowerCase('it-IT')));
  const defaultEuro = (game.config.defaultBuyInCents / 100).toString().replace('.', ',');

  openModal(
    'Nuovo Giocatore a Partita Iniziata',
    `
      <form id="lateJoinForm" style="display:flex;flex-direction:column;gap:12px;" autocomplete="off">
        ${
          availableFromRoster.length > 0
            ? `
          <div class="field-group">
            <span class="field-label-dark">Scegli dagli amici salvati</span>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${availableFromRoster
                .map(
                  (n) => `
                <button type="button" class="btn btn-sm btn-outline-dark" data-pick-late="${esc(n)}">
                  + ${esc(n)}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }

        <div class="field-group">
          <label class="field-label-dark" for="lateNameInput">Nome giocatore</label>
          <input type="text" id="lateNameInput" class="input-field" placeholder="Es. Davide" required />
        </div>

        <div class="field-group">
          <label class="field-label-dark" for="lateBuyInInput">Quota d'ingresso (€)</label>
          <input type="text" inputmode="decimal" id="lateBuyInInput" class="input-field" value="${esc(defaultEuro)}" required />
        </div>

        <button type="submit" class="btn btn-green btn-lg">Aggiungi al Tavolo</button>
      </form>
    `,
    (box) => {
      const nameInput = box.querySelector('#lateNameInput');
      const buyInput = box.querySelector('#lateBuyInInput');
      nameInput?.focus();

      box.querySelectorAll('[data-pick-late]').forEach((b) => {
        b.addEventListener('click', () => {
          nameInput.value = b.getAttribute('data-pick-late');
        });
      });

      box.querySelector('#lateJoinForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        const cents = parseEuroToCents(buyInput.value, { allowZero: true });
        if (!name || cents === null) {
          showToast('Controlla nome e quota in euro');
          return;
        }
        try {
          const updated = addLatePlayer(game, name, cents);
          state.roster = mergeIntoRoster([name]);
          persistActiveGame(updated);
          closeModal();
          showToast(`${name} è entrato al tavolo!`);
          render();
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  );
}

function openEarlyExitModal(playerId) {
  const game = state.activeGame;
  const player = game.players.find((p) => p.id === playerId);
  if (!player) return;

  const isUniform = game.config.mode === 'uniform';
  let localUnit = isUniform ? 'chips' : 'colors'; // 'chips' | 'euros' | 'colors'
  let colorCounts = {};
  let currentCents = player.buyInCents;
  let currentChips = isUniform ? centsToChips(currentCents, game.config) : null;

  function renderModalContent() {
    const net = currentCents - player.buyInCents;
    const pillClass = net > 0 ? 'positive' : net < 0 ? 'negative' : 'even';
    const verdict =
      net > 0
        ? `Deve RICEVERE ${formatCents(net)}`
        : net < 0
          ? `Deve DARE ${formatCents(Math.abs(net))}`
          : 'Chiude IN PARI (0,00 €)';

    openModal(
      `Uscita Anticipata · ${player.name}`,
      `
        <p style="margin:0 0 12px;font-size:0.86rem;color:var(--ink-muted);font-weight:600;">
          Conta le fiches che <strong>${esc(player.name)}</strong> rimette nella scatola. Il suo saldo resterà bloccato per i conti di fine serata.
        </p>

        ${
          isUniform
            ? `
          <div class="segmented segmented-dark" style="margin-bottom:12px;">
            <button type="button" class="seg-btn ${localUnit === 'chips' ? 'active' : ''}" data-exit-unit="chips">
              Inserisci N° Fiches
            </button>
            <button type="button" class="seg-btn ${localUnit === 'euros' ? 'active' : ''}" data-exit-unit="euros">
              Inserisci Valore (€)
            </button>
          </div>
          <div class="field-group">
            <label class="field-label-dark" for="earlyExitValInput">
              ${localUnit === 'chips' ? 'Fiches riconsegnate alla banca' : 'Valore riconsegnato in €'}
            </label>
            <input
              type="text"
              inputmode="decimal"
              id="earlyExitValInput"
              class="input-field"
              value="${
                localUnit === 'chips'
                  ? esc(formatChips(currentChips ?? 0))
                  : esc((currentCents / 100).toFixed(2).replace('.', ','))
              }"
            />
          </div>
        `
            : `
          <div class="segmented segmented-dark" style="margin-bottom:12px;">
            <button type="button" class="seg-btn ${localUnit === 'colors' ? 'active' : ''}" data-exit-unit="colors">
              Conta per Colore
            </button>
            <button type="button" class="seg-btn ${localUnit === 'euros' ? 'active' : ''}" data-exit-unit="euros">
              Totale diretto (€)
            </button>
          </div>
          ${
            localUnit === 'colors'
              ? `
            <div class="color-counter-grid">
              ${game.config.colors
                .map(
                  (col) => `
                <div class="color-counter-row">
                  <div class="color-counter-info">
                    ${renderChipSvg(col.hex, col.rim, 22)}
                    <span>${esc(col.name)} <small style="color:var(--ink-muted);">(${formatCents(col.valueCents)})</small></span>
                  </div>
                  <div class="color-counter-controls">
                    <button type="button" class="stepper-btn" style="width:32px;height:32px;" data-col-step="${esc(col.id)}" data-delta="-1">−</button>
                    <input
                      type="number"
                      min="0"
                      class="color-qty-input"
                      data-col-input="${esc(col.id)}"
                      value="${Number(colorCounts[col.id] || 0)}"
                    />
                    <button type="button" class="stepper-btn" style="width:32px;height:32px;" data-col-step="${esc(col.id)}" data-delta="1">+</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : `
            <div class="field-group">
              <label class="field-label-dark" for="earlyExitValInput">Valore totale fiches riconsegnate (€)</label>
              <input
                type="text"
                inputmode="decimal"
                id="earlyExitValInput"
                class="input-field"
                value="${esc((currentCents / 100).toFixed(2).replace('.', ','))}"
              />
            </div>
          `
          }
        `
        }

        <!-- Box Risultato Live di A -->
        <div id="earlyExitPreviewBox" style="margin:14px 0;padding:13px;border-radius:14px;background:#f8fafc;border:1.5px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div style="font-size:0.84rem;color:var(--ink-muted);font-weight:700;">
            Aveva preso: <strong style="color:var(--ink-black);">${formatCents(player.buyInCents)}</strong><br/>
            Riconsegna: <strong id="earlyOutLabel" style="color:var(--ink-black);">${formatCents(currentCents)}</strong>
          </div>
          <div id="earlyNetPill" class="net-pill ${pillClass}">
            <span class="net-pill-amount" id="earlyNetAmount">${formatCents(net, { showSign: true })}</span>
            <span class="net-pill-caption" id="earlyNetVerdict">${verdict}</span>
          </div>
        </div>

        <button type="button" id="confirmEarlyExitBtn" class="btn btn-green btn-lg">
          Conferma Uscita di ${esc(player.name)}
        </button>
      `,
      (box) => {
        function refreshPreviewInDom() {
          const n = currentCents - player.buyInCents;
          const cls = n > 0 ? 'positive' : n < 0 ? 'negative' : 'even';
          const verd =
            n > 0
              ? `Deve RICEVERE ${formatCents(n)}`
              : n < 0
                ? `Deve DARE ${formatCents(Math.abs(n))}`
                : 'Chiude IN PARI';
          box.querySelector('#earlyOutLabel').textContent = formatCents(currentCents);
          const pill = box.querySelector('#earlyNetPill');
          pill.className = `net-pill ${cls}`;
          box.querySelector('#earlyNetAmount').textContent = formatCents(n, { showSign: true });
          box.querySelector('#earlyNetVerdict').textContent = verd;
        }

        box.querySelectorAll('[data-exit-unit]').forEach((b) => {
          b.addEventListener('click', () => {
            localUnit = b.getAttribute('data-exit-unit');
            renderModalContent();
          });
        });

        const valInput = box.querySelector('#earlyExitValInput');
        if (valInput) {
          valInput.focus();
          valInput.select();
          valInput.addEventListener('input', () => {
            if (localUnit === 'chips') {
              const ch = parseChipCount(valInput.value);
              currentChips = ch ?? 0;
              currentCents = chipsToCents(currentChips, game.config);
            } else {
              const c = parseEuroToCents(valInput.value);
              currentCents = c ?? 0;
              if (isUniform) currentChips = centsToChips(currentCents, game.config);
            }
            refreshPreviewInDom();
          });
        }

        box.querySelectorAll('[data-col-step]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const colId = btn.getAttribute('data-col-step');
            const delta = Number(btn.getAttribute('data-delta'));
            colorCounts[colId] = Math.max(0, (Number(colorCounts[colId]) || 0) + delta);
            const inp = box.querySelector(`[data-col-input="${colId}"]`);
            if (inp) inp.value = String(colorCounts[colId]);
            currentCents = colorCountsToCents(colorCounts, game.config.colors);
            refreshPreviewInDom();
          });
        });

        box.querySelectorAll('[data-col-input]').forEach((inp) => {
          inp.addEventListener('input', () => {
            const colId = inp.getAttribute('data-col-input');
            colorCounts[colId] = Math.max(0, Number(inp.value) || 0);
            currentCents = colorCountsToCents(colorCounts, game.config.colors);
            refreshPreviewInDom();
          });
        });

        box.querySelector('#confirmEarlyExitBtn')?.addEventListener('click', () => {
          try {
            const updated = earlyExitPlayer(game, playerId, {
              cashOutCents: currentCents,
              cashOutChips: isUniform ? currentChips : null,
              cashOutColorCounts: !isUniform && localUnit === 'colors' ? colorCounts : null
            });
            persistActiveGame(updated);
            closeModal();
            showToast(`${player.name} uscito (${formatCents(currentCents - player.buyInCents, { showSign: true })})`);
            render();
          } catch (err) {
            showToast(err.message);
          }
        });
      }
    );
  }

  renderModalContent();
}

/* ==========================================================================
   SCHERMATA 3: CHIUSURA PARTITA · CONTA FICHES & QUADRATURA ("SOTTO IL DIVANO")
   ========================================================================== */
function renderClosingScreen() {
  const game = state.activeGame;
  if (!game) {
    state.tableScreen = 'setup';
    renderSetupScreen();
    return;
  }

  const isUniform = game.config.mode === 'uniform';
  const activePlayers = game.players.filter((p) => p.status === 'active');
  const exitedPlayers = game.players.filter((p) => p.status === 'exited');
  const preview = computeClosingPreview(game, state.closingDraft, state.resolutionMode);

  mainEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;">
      <button type="button" class="btn btn-sm btn-outline-light" id="backToLiveBtn">
        ← Torna al Tavolo Live
      </button>
      ${
        isUniform
          ? `
        <div class="segmented" style="width:210px;">
          <button type="button" class="seg-btn ${state.closingInputUnit === 'chips' ? 'active' : ''}" data-close-unit="chips" style="padding:6px 8px;font-size:0.78rem;">
            N° Fiches
          </button>
          <button type="button" class="seg-btn ${state.closingInputUnit === 'euros' ? 'active' : ''}" data-close-unit="euros" style="padding:6px 8px;font-size:0.78rem;">
            Euro (€)
          </button>
        </div>
      `
          : ''
      }
    </div>

    <!-- Barra Sticky Quadratura Fiches -->
    <section class="reconcile-sticky" id="reconcileStickyBox">
      ${buildReconcileBannerHtml(game, preview)}
    </section>

    <!-- Input Fiches Giocatori Rimasti -->
    <section class="players-stack">
      ${activePlayers
        .map((p) => {
          const entry = state.closingDraft[p.id];
          const hasEntry = entry && entry.cashOutCents !== null && entry.cashOutCents !== undefined;
          const rowPreview = preview.playerRows.find((r) => r.id === p.id);
          const net = hasEntry ? rowPreview.netCents : null;
          const netClass = net > 0 ? 'positive' : net < 0 ? 'negative' : 'even';

          if (isUniform) {
            const displayVal =
              entry?.rawText !== undefined
                ? entry.rawText
                : hasEntry
                  ? state.closingInputUnit === 'chips'
                    ? formatChips(entry.cashOutChips ?? centsToChips(entry.cashOutCents, game.config))
                    : (entry.cashOutCents / 100).toFixed(2).replace('.', ',')
                  : '';

            return `
              <article class="count-row-card" data-player-box="${esc(p.id)}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <div>
                    <h3 class="player-name-black" style="font-size:1.1rem;">${esc(p.name)}</h3>
                    <div class="player-meta">Aveva preso: ${formatCents(p.buyInCents)} (${formatChips(centsToChips(p.buyInCents, game.config))} fiches)</div>
                  </div>
                  <div data-net-badge="${esc(p.id)}">
                    ${
                      hasEntry
                        ? `<div class="net-pill ${netClass}">
                             <span class="net-pill-amount">${formatCents(net, { showSign: true })}</span>
                             <span class="net-pill-caption">${formatCents(rowPreview.finalCashOutCents)}</span>
                           </div>`
                        : `<span style="font-size:0.78rem;font-weight:700;color:var(--ink-subtle);">Da contare</span>`
                    }
                  </div>
                </div>

                <div class="count-input-wrap">
                  <button type="button" class="stepper-btn" data-step-final="${esc(p.id)}" data-step-dir="-1">−</button>
                  <input
                    type="text"
                    inputmode="decimal"
                    class="input-field"
                    placeholder="${state.closingInputUnit === 'chips' ? 'Quante fiches ha? (es. 0, 20...)' : 'Quanti € di fiches ha?'}"
                    value="${esc(displayVal)}"
                    data-final-input="${esc(p.id)}"
                  />
                  <button type="button" class="stepper-btn" data-step-final="${esc(p.id)}" data-step-dir="1">+</button>
                </div>
              </article>
            `;
          }

          // Modalità Colori
          const euroVal =
            entry?.rawText !== undefined
              ? entry.rawText
              : hasEntry
                ? (entry.cashOutCents / 100).toFixed(2).replace('.', ',')
                : '';

          return `
            <article class="count-row-card" data-player-box="${esc(p.id)}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <div>
                  <h3 class="player-name-black" style="font-size:1.1rem;">${esc(p.name)}</h3>
                  <div class="player-meta">Aveva preso: ${formatCents(p.buyInCents)}</div>
                </div>
                <div data-net-badge="${esc(p.id)}">
                  ${
                    hasEntry
                      ? `<div class="net-pill ${netClass}">
                           <span class="net-pill-amount">${formatCents(net, { showSign: true })}</span>
                           <span class="net-pill-caption">${formatCents(rowPreview.finalCashOutCents)}</span>
                         </div>`
                      : `<span style="font-size:0.78rem;font-weight:700;color:var(--ink-subtle);">Da contare</span>`
                  }
                </div>
              </div>

              <div class="count-input-wrap">
                <input
                  type="text"
                  inputmode="decimal"
                  class="input-field"
                  placeholder="Totale in € (es. 14,50)"
                  value="${esc(euroVal)}"
                  data-final-euro-color="${esc(p.id)}"
                />
                <button type="button" class="btn btn-outline-dark btn-sm" data-open-color-calc="${esc(p.id)}" style="flex-shrink:0;padding:11px 12px;">
                  Conta colori
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </section>

    ${
      exitedPlayers.length > 0
        ? `
      <section class="felt-box">
        <h3 class="section-title" style="margin-bottom:8px;">Già contati all'uscita (${exitedPlayers.length})</h3>
        <div style="display:flex;flex-direction:column;gap:6px;font-size:0.88rem;">
          ${exitedPlayers
            .map((p) => {
              const net = (p.cashOutCents || 0) - p.buyInCents;
              return `<div style="display:flex;justify-content:space-between;">
                <span><strong>${esc(p.name)}</strong> (preso ${formatCents(p.buyInCents)} → fine ${formatCents(p.cashOutCents || 0)})</span>
                <strong style="color:${net >= 0 ? '#86efac' : '#fca5a5'};">${formatCents(net, { showSign: true })}</strong>
              </div>`;
            })
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <button
      type="button"
      id="finalizeGameBtn"
      class="btn btn-gold btn-lg"
      ${preview.isBalanced ? '' : 'disabled'}
    >
      ${
        !preview.allActiveEntered
          ? 'Inserisci le fiches di tutti i giocatori'
          : !preview.isBalanced
            ? 'Scegli sopra come pareggiare la differenza fiches'
            : 'Conferma e Vedi Riepilogo Chiaro Saldi'
      }
    </button>
  `;

  bindClosingEvents();
}

function buildReconcileBannerHtml(game, preview) {
  const isUniform = game.config.mode === 'uniform';
  const expText = isUniform
    ? `${formatChips(preview.expectedOnTableChips)} fiches (${formatCents(preview.expectedOnTableCents)})`
    : formatCents(preview.expectedOnTableCents);
  const cntText = isUniform
    ? `${formatChips(preview.countedOnTableChips)} fiches (${formatCents(preview.countedOnTableCents)})`
    : formatCents(preview.countedOnTableCents);

  let statusHtml = '';
  if (!preview.allActiveEntered) {
    const diff = preview.expectedOnTableCents - preview.countedOnTableCents;
    const remInfo =
      diff >= 0
        ? `Restano da assegnare ${isUniform ? `${formatChips(centsToChips(diff, game.config))} fiches (${formatCents(diff)})` : formatCents(diff)}`
        : `Superato il totale atteso di ${formatCents(Math.abs(diff))}`;
    statusHtml = `<div class="discrepancy-box ok" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.25);">
      Compila tutti i giocatori · ${remInfo}
    </div>`;
  } else if (preview.discrepancyCents === 0) {
    statusHtml = `<div class="discrepancy-box ok">
      ✓ Conti perfetti! Tutte le fiches sul tavolo tornano al centesimo.
    </div>`;
  } else {
    const isMissing = preview.discrepancyCents < 0;
    const absCents = Math.abs(preview.discrepancyCents);
    const absChips = isUniform ? `${formatChips(Math.abs(preview.discrepancyChips))} fiches / ` : '';
    const leaderBtnText = isMissing
      ? 'Abbuona a chi perde di più'
      : 'Scala da chi vince di più';

    statusHtml = `
      <div class="discrepancy-box warn">
        <div>
          ⚠️ ${
            isMissing
              ? `Mancano <strong>${absChips}${formatCents(absCents)}</strong> rispetto alla banca (fiche persa?).`
              : `Ci sono <strong>${absChips}${formatCents(absCents)} in più</strong> rispetto alla banca.`
          }
        </div>
        <div class="resolution-choices">
          <button type="button" class="res-chip ${state.resolutionMode === 'none' ? 'active' : ''}" data-res-mode="none">
            Riconto sopra
          </button>
          <button type="button" class="res-chip ${state.resolutionMode === 'split' ? 'active' : ''}" data-res-mode="split">
            Dividi in parti uguali
          </button>
          <button type="button" class="res-chip ${state.resolutionMode === 'leader' ? 'active' : ''}" data-res-mode="leader">
            ${leaderBtnText}
          </button>
        </div>
        ${
          preview.appliedStrategyLabel
            ? `<div style="margin-top:6px;font-size:0.78rem;color:#065f46;">✓ ${esc(preview.appliedStrategyLabel)}</div>`
            : ''
        }
      </div>
    `;
  }

  return `
    <div class="reconcile-numbers">
      <div class="reconcile-stat">
        <div class="reconcile-stat-label">Attese sul tavolo</div>
        <div class="reconcile-stat-val">${expText}</div>
      </div>
      <div class="reconcile-stat">
        <div class="reconcile-stat-label">Contate finora</div>
        <div class="reconcile-stat-val">${cntText}</div>
      </div>
    </div>
    ${statusHtml}
  `;
}

function refreshClosingLivePreviewWithoutBlur() {
  const game = state.activeGame;
  const preview = computeClosingPreview(game, state.closingDraft, state.resolutionMode);

  const sticky = document.getElementById('reconcileStickyBox');
  if (sticky) {
    sticky.innerHTML = buildReconcileBannerHtml(game, preview);
    bindReconcileChoiceButtons();
  }

  for (const row of preview.playerRows) {
    if (row.status !== 'active') continue;
    const badgeTarget = mainEl.querySelector(`[data-net-badge="${row.id}"]`);
    if (!badgeTarget) continue;
    const entry = state.closingDraft[row.id];
    const hasEntry = entry && entry.cashOutCents !== null && entry.cashOutCents !== undefined;
    if (!hasEntry) {
      badgeTarget.innerHTML = `<span style="font-size:0.78rem;font-weight:700;color:var(--ink-subtle);">Da contare</span>`;
    } else {
      const cls = row.netCents > 0 ? 'positive' : row.netCents < 0 ? 'negative' : 'even';
      badgeTarget.innerHTML = `
        <div class="net-pill ${cls}">
          <span class="net-pill-amount">${formatCents(row.netCents, { showSign: true })}</span>
          <span class="net-pill-caption">${formatCents(row.finalCashOutCents)}</span>
        </div>
      `;
    }
  }

  const finBtn = document.getElementById('finalizeGameBtn');
  if (finBtn) {
    finBtn.disabled = !preview.isBalanced;
    finBtn.textContent = !preview.allActiveEntered
      ? 'Inserisci le fiches di tutti i giocatori'
      : !preview.isBalanced
        ? 'Scegli sopra come pareggiare la differenza fiches'
        : 'Conferma e Vedi Riepilogo Chiaro Saldi';
  }
}

function bindReconcileChoiceButtons() {
  mainEl.querySelectorAll('[data-res-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.resolutionMode = btn.getAttribute('data-res-mode');
      refreshClosingLivePreviewWithoutBlur();
    });
  });
}

function bindClosingEvents() {
  const game = state.activeGame;

  document.getElementById('backToLiveBtn')?.addEventListener('click', () => {
    state.tableScreen = 'live';
    render();
  });

  // Switch Fiches / Euro in modalità valore unico
  mainEl.querySelectorAll('[data-close-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextUnit = btn.getAttribute('data-close-unit');
      if (nextUnit === state.closingInputUnit) return;
      state.closingInputUnit = nextUnit;
      // Rimuovi rawText per riformattare i valori convertiti
      for (const k of Object.keys(state.closingDraft)) {
        if (state.closingDraft[k]) delete state.closingDraft[k].rawText;
      }
      render();
    });
  });

  bindReconcileChoiceButtons();

  // Input diretto fiches o euro (modalità valore unico)
  mainEl.querySelectorAll('[data-final-input]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const pId = inp.getAttribute('data-final-input');
      const raw = inp.value;
      if (!raw.trim()) {
        delete state.closingDraft[pId];
      } else if (state.closingInputUnit === 'chips') {
        const ch = parseChipCount(raw);
        if (ch !== null) {
          state.closingDraft[pId] = {
            cashOutChips: ch,
            cashOutCents: chipsToCents(ch, game.config),
            rawText: raw
          };
        }
      } else {
        const c = parseEuroToCents(raw);
        if (c !== null) {
          state.closingDraft[pId] = {
            cashOutCents: c,
            cashOutChips: centsToChips(c, game.config),
            rawText: raw
          };
        }
      }
      refreshClosingLivePreviewWithoutBlur();
    });
  });

  // Bottoni +/- stepper rapidi
  mainEl.querySelectorAll('[data-step-final]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pId = btn.getAttribute('data-step-final');
      const dir = Number(btn.getAttribute('data-step-dir'));
      const cur = state.closingDraft[pId];
      if (state.closingInputUnit === 'chips') {
        const curChips = cur?.cashOutChips ?? 0;
        const nextChips = Math.max(0, Math.round((curChips + dir) * 100) / 100);
        state.closingDraft[pId] = {
          cashOutChips: nextChips,
          cashOutCents: chipsToCents(nextChips, game.config)
        };
      } else {
        const curCents = cur?.cashOutCents ?? 0;
        const stepCents = Math.max(50, Math.round(getSingleChipCents(game.config)));
        const nextCents = Math.max(0, curCents + dir * stepCents);
        state.closingDraft[pId] = {
          cashOutCents: nextCents,
          cashOutChips: centsToChips(nextCents, game.config)
        };
      }
      render();
    });
  });

  // Input euro diretto in modalità colori
  mainEl.querySelectorAll('[data-final-euro-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const pId = inp.getAttribute('data-final-euro-color');
      const raw = inp.value;
      if (!raw.trim()) {
        delete state.closingDraft[pId];
      } else {
        const c = parseEuroToCents(raw);
        if (c !== null) {
          state.closingDraft[pId] = {
            cashOutCents: c,
            cashOutColorCounts: null,
            rawText: raw
          };
        }
      }
      refreshClosingLivePreviewWithoutBlur();
    });
  });

  // Calcolatrice per colore in popup
  mainEl.querySelectorAll('[data-open-color-calc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pId = btn.getAttribute('data-open-color-calc');
      const player = game.players.find((p) => p.id === pId);
      const counts = { ...(state.closingDraft[pId]?.cashOutColorCounts || {}) };

      openModal(
        `Conta Fiches a Colori · ${player.name}`,
        `
          <div class="color-counter-grid">
            ${game.config.colors
              .map(
                (col) => `
              <div class="color-counter-row">
                <div class="color-counter-info">
                  ${renderChipSvg(col.hex, col.rim, 24)}
                  <span>${esc(col.name)} <small style="color:var(--ink-muted);">(${formatCents(col.valueCents)})</small></span>
                </div>
                <div class="color-counter-controls">
                  <button type="button" class="stepper-btn" style="width:34px;height:34px;" data-mcol-step="${esc(col.id)}" data-delta="-1">−</button>
                  <input type="number" min="0" class="color-qty-input" data-mcol-inp="${esc(col.id)}" value="${Number(counts[col.id] || 0)}" />
                  <button type="button" class="stepper-btn" style="width:34px;height:34px;" data-mcol-step="${esc(col.id)}" data-delta="1">+</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
          <div style="margin:14px 0;padding:11px;background:#f1f5f9;border-radius:11px;display:flex;justify-content:space-between;font-weight:800;">
            <span>Totale contato:</span>
            <strong id="mcolTotalLabel">${formatCents(colorCountsToCents(counts, game.config.colors))}</strong>
          </div>
          <button type="button" id="applyColorCalcBtn" class="btn btn-green btn-lg">Applica a ${esc(player.name)}</button>
        `,
        (box) => {
          function updateSum() {
            box.querySelector('#mcolTotalLabel').textContent = formatCents(
              colorCountsToCents(counts, game.config.colors)
            );
          }
          box.querySelectorAll('[data-mcol-step]').forEach((b) => {
            b.addEventListener('click', () => {
              const cid = b.getAttribute('data-mcol-step');
              const d = Number(b.getAttribute('data-delta'));
              counts[cid] = Math.max(0, (Number(counts[cid]) || 0) + d);
              box.querySelector(`[data-mcol-inp="${cid}"]`).value = String(counts[cid]);
              updateSum();
            });
          });
          box.querySelectorAll('[data-mcol-inp]').forEach((inp) => {
            inp.addEventListener('input', () => {
              const cid = inp.getAttribute('data-mcol-inp');
              counts[cid] = Math.max(0, Number(inp.value) || 0);
              updateSum();
            });
          });
          box.querySelector('#applyColorCalcBtn')?.addEventListener('click', () => {
            const totalCents = colorCountsToCents(counts, game.config.colors);
            state.closingDraft[pId] = {
              cashOutCents: totalCents,
              cashOutColorCounts: counts
            };
            closeModal();
            render();
          });
        }
      );
    });
  });

  // Conferma definitiva conti e archiviazione nello storico
  document.getElementById('finalizeGameBtn')?.addEventListener('click', () => {
    try {
      const settled = finalizeGame(game, state.closingDraft, state.resolutionMode);
      state.history = archiveSettledGame(settled);
      // Ricorda tutti i partecipanti di questa serata per la prossima volta
      state.setup.selectedPlayers = settled.players.map((p) => p.name);
      persistSetup();
      persistActiveGame(null);
      state.viewingSettledGameId = settled.id;
      state.closingDraft = {};
      state.resolutionMode = 'none';
      state.tableScreen = 'summary';
      showToast('Serata salvata nello storico!');
      render(true);
    } catch (err) {
      showToast(err.message);
    }
  });
}

/* ==========================================================================
   SCHERMATA 4: RIEPILOGO CHIARO SALDI & PASSAGGI (ANCHE SENZA WHATSAPP)
   ========================================================================== */
function renderSummaryScreen() {
  const settled = state.history.find((g) => g.id === state.viewingSettledGameId);
  if (!settled) {
    state.tableScreen = 'setup';
    renderSetupScreen();
    return;
  }

  const dateLabel = new Date(settled.finishedAt || settled.createdAt).toLocaleString('it-IT', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const totalBank = settled.players.reduce((s, p) => s + p.buyInCents, 0);
  const sortedPlayers = [...settled.players].sort((a, b) => (b.netCents ?? 0) - (a.netCents ?? 0));
  const totalPositive = sortedPlayers
    .filter((p) => (p.netCents ?? 0) > 0)
    .reduce((s, p) => s + p.netCents, 0);
  const totalNegative = sortedPlayers
    .filter((p) => (p.netCents ?? 0) < 0)
    .reduce((s, p) => s + Math.abs(p.netCents), 0);

  const transfers = settled.transfers || [];
  const paidCount = transfers.filter((t) => t.paid).length;

  mainEl.innerHTML = `
    <!-- Intestazione Riepilogo -->
    <section class="felt-box">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <div>
          <h2 class="section-title">Riepilogo Finale Serata</h2>
          <div style="font-size:0.95rem;font-weight:800;color:#ffffff;text-transform:capitalize;margin-top:2px;">
            ${esc(dateLabel)}
          </div>
          <div style="font-size:0.83rem;color:rgba(255,255,255,0.82);margin-top:3px;">
            ${settled.players.length} giocatori · Banca totale giocata: <strong>${formatCents(totalBank)}</strong>
          </div>
        </div>
      </div>
      ${
        settled.discrepancyResolution?.label
          ? `<div style="margin-top:10px;padding:8px 10px;border-radius:9px;background:rgba(240,201,92,0.16);border:1px solid var(--gold-border);font-size:0.8rem;font-weight:700;">
               Nota pareggio fiches: ${esc(settled.discrepancyResolution.label)}
             </div>`
          : ''
      }
    </section>

    <!-- SEZIONE 1: CHI PAGA CHI (Passaggi minimi immediati) -->
    <section class="ivory-card">
      <div class="section-heading">
        <h2 class="section-title-dark">
          1. Chi paga chi (${transfers.length} ${transfers.length === 1 ? 'passaggio' : 'passaggi'})
        </h2>
        ${
          transfers.length > 0
            ? `<span style="font-size:0.78rem;font-weight:800;color:var(--win-green);">
                 ${paidCount}/${transfers.length} saldati
               </span>`
            : ''
        }
      </div>

      ${
        transfers.length === 0
          ? `<p style="margin:6px 0;font-weight:800;color:var(--win-green);">
               Tutti hanno chiuso esattamente in pari! Nessun passaggio di denaro necessario.
             </p>`
          : `
        <div class="transfer-list">
          ${transfers
            .map(
              (tr) => `
            <div class="transfer-card ${tr.paid ? 'is-paid' : ''}">
              <div class="transfer-names">
                <span class="transfer-person" title="${esc(tr.fromName)}">${esc(tr.fromName)}</span>
                <span class="transfer-arrow">➔</span>
                <span class="transfer-amount-badge">${formatCents(tr.amountCents)}</span>
                <span class="transfer-arrow">➔</span>
                <span class="transfer-person" title="${esc(tr.toName)}">${esc(tr.toName)}</span>
              </div>
              <div class="transfer-bottom-row">
                <div class="transfer-sentence" title="${esc(tr.fromName)} deve dare ${formatCents(tr.amountCents)} a ${esc(tr.toName)}">
                  <strong>${esc(tr.fromName)}</strong> deve dare <strong>${formatCents(tr.amountCents)}</strong> a <strong>${esc(tr.toName)}</strong>
                </div>
                <button
                  type="button"
                  class="paid-toggle-btn ${tr.paid ? 'paid' : ''}"
                  data-toggle-paid="${esc(tr.id)}"
                >
                  ${tr.paid ? '✓ Saldato' : 'Segna saldato'}
                </button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
      }
    </section>

    <!-- SEZIONE 2: QUADRO TRASPARENTE SALDI DI OGNUNO (Chiarissimo anche per chi non è nel gruppo) -->
    <section class="ivory-card">
      <div class="section-heading">
        <h2 class="section-title-dark">2. Dettaglio Saldi Individuali</h2>
      </div>
      <p class="helper-text-dark" style="margin:0 0 11px;">
        Differenza tra le fiches riconsegnate a fine gioco e quanto ognuno aveva preso dalla banca iniziale/ricariche.
      </p>

      <div class="balance-summary-list">
        ${sortedPlayers
          .map((p) => {
            const finalOut = p.finalCashOutCents ?? p.cashOutCents ?? 0;
            const net = p.netCents ?? finalOut - p.buyInCents;
            const rowType = net > 0 ? 'winner' : net < 0 ? 'loser' : 'even';
            const pillClass = net > 0 ? 'positive' : net < 0 ? 'negative' : 'even';
            const verdict =
              net > 0
                ? `Deve ricevere ${formatCents(net)}`
                : net < 0
                  ? `Deve dare ${formatCents(Math.abs(net))}`
                  : 'In pari';
            const adjNote =
              p.adjustmentCents && p.adjustmentCents !== 0
                ? ` (incl. ${formatCents(p.adjustmentCents, { showSign: true })} pareggio)`
                : '';

            return `
              <div class="balance-player-row ${rowType}">
                <div class="balance-row-header">
                  <div>
                    <span class="player-name-black" style="font-size:1.06rem;">${esc(p.name)}</span>
                    ${p.status === 'exited' ? '<span class="tag-exited">Uscito prima</span>' : ''}
                  </div>
                  <div class="net-pill ${pillClass}">
                    <span class="net-pill-amount">${formatCents(net, { showSign: true })}</span>
                    <span class="net-pill-caption">${verdict}</span>
                  </div>
                </div>
                <div class="balance-breakdown">
                  <div>Preso in banca: <strong>${formatCents(p.buyInCents)}</strong></div>
                  <div style="text-align:right;">Fiches finali: <strong>${formatCents(finalOut)}</strong>${esc(adjNote)}</div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="zero-sum-proof">
        Quadratura verificata: Totale vincite (+${formatCents(totalPositive)}) = Totale perdite (-${formatCents(totalNegative)})
      </div>
    </section>

    <!-- Azioni Condivisione & Nuova Serata -->
    <div class="action-row-2">
      <button type="button" class="btn btn-green" id="sendWhatsappBtn">
        Invia su WhatsApp
      </button>
      <button type="button" class="btn btn-outline-light" id="nativeShareBtn">
        Condividi / Copia
      </button>
    </div>

    <button type="button" class="btn btn-gold btn-lg" id="newNightFromSummaryBtn">
      Nuova Serata
    </button>
  `;

  // Spunta Saldato / Da saldare
  mainEl.querySelectorAll('[data-toggle-paid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const trId = btn.getAttribute('data-toggle-paid');
      state.history = toggleTransferPaidInHistory(settled.id, trId);
      render();
    });
  });

  // Apri direttamente WhatsApp con il messaggio già pronto (l'utente sceglie il gruppo o il contatto)
  document.getElementById('sendWhatsappBtn')?.addEventListener('click', () => {
    const text = buildShareText(settled, { whatsapp: true });
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  });

  // Condivisione nativa in testo semplice (senza asterischi) oppure copia negli appunti
  document.getElementById('nativeShareBtn')?.addEventListener('click', async () => {
    const text = buildShareText(settled, { whatsapp: false });
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Abaco · Conti serata', text });
        return;
      } catch {
        // Utente ha chiuso lo sheet
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Testo copiato negli appunti');
    } catch {
      fallbackCopyText(text);
    }
  });

  // Nuova serata
  document.getElementById('newNightFromSummaryBtn')?.addEventListener('click', () => {
    state.viewingSettledGameId = null;
    state.tableScreen = 'setup';
    render(true);
  });
}

function fallbackCopyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast('Riepilogo copiato negli appunti!');
}

/* ==========================================================================
   SCHERMATA 5: STORICO SERATE (CANCELLABILE SINGOLARMENTE O TUTTO, NO CLASSIFICA)
   ========================================================================== */
function renderHistoryTab() {
  const list = state.history;

  if (list.length === 0) {
    mainEl.innerHTML = `
      <section class="felt-box empty-state">
        <div>${renderChipSvg('#c81e1e', '#f5d061', 46)}</div>
        <h3>Nessuna serata in archivio</h3>
        <p style="font-size:0.88rem;opacity:0.85;margin:0 0 16px;">
          Quando chiudi una partita, i saldi e i passaggi da saldare compariranno qui.
        </p>
        <button type="button" class="btn btn-gold" id="goTableFromEmptyBtn">
          Vai al Tavolo
        </button>
      </section>
    `;
    document.getElementById('goTableFromEmptyBtn')?.addEventListener('click', () => setTab('table'));
    return;
  }

  mainEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <h2 class="section-title" style="margin:0;">Serate Salvate (${list.length})</h2>
      <button type="button" class="btn btn-sm btn-outline-light" id="clearAllHistoryBtn">
        Cancella tutto lo storico
      </button>
    </div>

    <div class="players-stack">
      ${list
        .map((g) => {
          const d = new Date(g.finishedAt || g.createdAt).toLocaleString('it-IT', {
            weekday: 'short',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          });
          const totalBank = (g.players || []).reduce((s, p) => s + p.buyInCents, 0);
          const names = (g.players || []).map((p) => p.name).join(', ');
          const transfers = g.transfers || [];
          const paidCount = transfers.filter((t) => t.paid).length;
          const allPaid = transfers.length === 0 || paidCount === transfers.length;

          return `
            <article class="history-card">
              <div class="history-top">
                <div>
                  <div class="history-date" style="text-transform:capitalize;">${esc(d)}</div>
                  <div class="history-players">${esc(names)}</div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div style="font-size:1.05rem;font-weight:900;">${formatCents(totalBank)}</div>
                  <div style="font-size:0.75rem;font-weight:800;color:${allPaid ? 'var(--win-green)' : '#b45309'};">
                    ${
                      transfers.length === 0
                        ? 'Tutti in pari'
                        : allPaid
                          ? '✓ Tutti saldati'
                          : `${paidCount}/${transfers.length} saldati`
                    }
                  </div>
                </div>
              </div>

              <div class="action-row-2">
                <button type="button" class="btn btn-green btn-sm" data-open-history="${esc(g.id)}">
                  Apri Saldi &amp; Passaggi
                </button>
                <button type="button" class="btn btn-danger-soft btn-sm" data-del-history="${esc(g.id)}">
                  Elimina serata
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  // Apri dettaglio serata
  mainEl.querySelectorAll('[data-open-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewingSettledGameId = btn.getAttribute('data-open-history');
      state.tab = 'table';
      state.tableScreen = 'summary';
      render();
    });
  });

  // Elimina singola serata dallo storico
  mainEl.querySelectorAll('[data-del-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gid = btn.getAttribute('data-del-history');
      openModal(
        'Eliminare questa serata?',
        `
          <p style="margin:0 0 14px;color:var(--ink-muted);font-weight:600;">
            La serata selezionata verrà rimossa definitivamente dallo storico.
          </p>
          <div class="action-row-2">
            <button type="button" class="btn btn-outline-dark" id="cancelDelHistBtn">Annulla</button>
            <button type="button" class="btn btn-danger-soft" id="confirmDelHistBtn">Elimina</button>
          </div>
        `,
        (box) => {
          box.querySelector('#cancelDelHistBtn')?.addEventListener('click', closeModal);
          box.querySelector('#confirmDelHistBtn')?.addEventListener('click', () => {
            state.history = deleteHistoryEntry(gid);
            if (state.viewingSettledGameId === gid) {
              state.viewingSettledGameId = null;
              state.tableScreen = state.activeGame ? 'live' : 'setup';
            }
            closeModal();
            showToast('Serata eliminata dallo storico');
            render();
          });
        }
      );
    });
  });

  // Svuota tutto lo storico
  document.getElementById('clearAllHistoryBtn')?.addEventListener('click', () => {
    openModal(
      'Cancellare tutto lo storico?',
      `
        <p style="margin:0 0 14px;color:var(--ink-muted);font-weight:600;">
          Verranno eliminate tutte le ${list.length} serate salvate. I nomi degli amici e le configurazioni predefinite resteranno salvati.
        </p>
        <div class="action-row-2">
          <button type="button" class="btn btn-outline-dark" id="cancelClearAllBtn">Annulla</button>
          <button type="button" class="btn btn-danger-soft" id="confirmClearAllBtn">Cancella tutto</button>
        </div>
      `,
      (box) => {
        box.querySelector('#cancelClearAllBtn')?.addEventListener('click', closeModal);
        box.querySelector('#confirmClearAllBtn')?.addEventListener('click', () => {
          state.history = clearAllHistory();
          state.viewingSettledGameId = null;
          if (!state.activeGame) state.tableScreen = 'setup';
          closeModal();
          showToast('Storico completamente cancellato');
          render();
        });
      }
    );
  });
}

/* ---------- Render Principale ---------- */
let lastRenderedViewKey = '';

function render(forceScrollTop = false) {
  const viewKey = `${state.tab}:${state.tableScreen}`;
  const viewChanged = viewKey !== lastRenderedViewKey;
  lastRenderedViewKey = viewKey;

  updateTopNav();
  if (state.tab === 'history') {
    renderHistoryTab();
  } else if (state.tableScreen === 'live' && state.activeGame) {
    renderLiveScreen();
  } else if (state.tableScreen === 'closing' && state.activeGame) {
    renderClosingScreen();
  } else if (state.tableScreen === 'summary' && state.viewingSettledGameId) {
    renderSummaryScreen();
  } else {
    state.tableScreen = 'setup';
    renderSetupScreen();
  }

  if (forceScrollTop || viewChanged) {
    window.scrollTo(0, 0);
  }
}

/* ---------- Registrazione Service Worker PWA Offline ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Silenzioso in ambienti file://
    });
  });
}

render();
