const STORAGE_KEY = "xlch-session";
const RULES_VERSION = "2025-12-27";
const SEATS = ["E", "S", "W", "N"];
const SEAT_LABEL = {
  E: "\u7238",
  S: "\u5988",
  W: "\u6676\u6676",
  N: "\u7535",
};
const HAND_VALUES = {
  PINGHU: 1,
  PONGPONG: 3,
  QINGYISE: 6,
  QING_PONGPONG: 9,
};
const DICE_IMAGES = [
  "",
  "./icons/Dice_1.png",
  "./icons/Dice_2.png",
  "./icons/Dice_3.png",
  "./icons/Dice_4.png",
  "./icons/Dice_5.png",
  "./icons/Dice_6.png",
];

const TEXT = {
  up: "\u4E0A\u5BB6",
  down: "\u4E0B\u5BB6",
  across: "\u5BF9\u5BB6",
  self: "\u81EA\u5DF1",
  unnamed: "\u672A\u547D\u540D",
  needShooter: "\u660E\u6760\u9700\u8981\u9009\u62E9\u70B9\u6760\u8005",
  confirmReset: "\u786E\u5B9A\u6E05\u7A7A\u672C\u5C40\u6570\u636E\uFF1F",
  importFail: "\u5BFC\u5165\u5931\u8D25\uFF1A\u6587\u4EF6\u683C\u5F0F\u4E0D\u6B63\u786E",
};

const state = {
  session: normalizeSession(loadSession()),
  currentRoundId: null,
  saveTimer: null,
};

function loadSession() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (_) {}
  }
  return {
    rulesVersion: RULES_VERSION,
    players: [
      { id: "p-E", name: SEAT_LABEL.E, seat: "E" },
      { id: "p-S", name: SEAT_LABEL.S, seat: "S" },
      { id: "p-W", name: SEAT_LABEL.W, seat: "W" },
      { id: "p-N", name: SEAT_LABEL.N, seat: "N" },
    ],
    rounds: [],
    ledger: [],
  };
}

function normalizeSession(session) {
  const s = session || {};
  if (!s.players) {
    s.players = [
      { id: "p-E", name: SEAT_LABEL.E, seat: "E" },
      { id: "p-S", name: SEAT_LABEL.S, seat: "S" },
      { id: "p-W", name: SEAT_LABEL.W, seat: "W" },
      { id: "p-N", name: SEAT_LABEL.N, seat: "N" },
    ];
  }
  if (!s.rounds) s.rounds = [];
  if (!s.ledger) s.ledger = [];
  s.rounds.forEach((r) => {
    if (!r.createdAt) r.createdAt = Date.now();
    if (!r.updatedAt) r.updatedAt = r.createdAt;
    if (!r.winSettings) r.winSettings = {};
    if (!r.penaltyStatus) r.penaltyStatus = {};
    if (!r.events) r.events = [];
  });
  return s;
}

function saveSession() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.session));
  queueRemoteSave();
}

function queueRemoteSave() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.session),
    }).catch(() => {});
  }, 300);
}

function loadRemoteSession() {
  return fetch("/api/session")
    .then((r) => r.json())
    .then((payload) => {
      if (payload && payload.ok && payload.data) return normalizeSession(payload.data);
      return null;
    })
    .catch(() => {});
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function getPlayers() {
  return state.session.players;
}

function getPlayerById(id) {
  return getPlayers().find((p) => p.id === id);
}

function getCurrentRound() {
  return state.session.rounds.find((r) => r.id === state.currentRoundId);
}

function touchRound(round) {
  if (!round) return;
  round.updatedAt = Date.now();
}

function mergeSessions(localSession, remoteSession) {
  if (!remoteSession) return localSession;
  const local = normalizeSession(localSession);
  const remote = normalizeSession(remoteSession);

  const roundMap = new Map();
  const pickRound = (a, b) => {
    const ta = a.updatedAt || a.createdAt || 0;
    const tb = b.updatedAt || b.createdAt || 0;
    return ta >= tb ? a : b;
  };

  local.rounds.forEach((r) => roundMap.set(r.id, r));
  remote.rounds.forEach((r) => {
    if (!roundMap.has(r.id)) roundMap.set(r.id, r);
    else roundMap.set(r.id, pickRound(roundMap.get(r.id), r));
  });

  const ledgerByRound = new Map();
  const collectLedger = (sess) => {
    (sess.ledger || []).forEach((l) => {
      if (!ledgerByRound.has(l.roundId)) ledgerByRound.set(l.roundId, []);
      ledgerByRound.get(l.roundId).push(l);
    });
  };
  collectLedger(local);
  collectLedger(remote);

  const mergedRounds = Array.from(roundMap.values()).sort(
    (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
  );

  const mergedLedger = [];
  mergedRounds.forEach((r) => {
    const chosen = roundMap.get(r.id);
    const source = chosen === local.rounds.find((x) => x.id === r.id) ? "local" : "remote";
    const sourceLedger =
      source === "local"
        ? (local.ledger || []).filter((l) => l.roundId === r.id)
        : (remote.ledger || []).filter((l) => l.roundId === r.id);
    sourceLedger.forEach((l) => mergedLedger.push(l));
  });

  return {
    rulesVersion: local.rulesVersion || remote.rulesVersion || RULES_VERSION,
    players: local.players || remote.players,
    rounds: mergedRounds,
    ledger: mergedLedger,
  };
}


function selectRoundFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const roundId = params.get("round");
  if (!roundId) return false;
  const exists = state.session.rounds.some((r) => r.id === roundId);
  if (exists) {
    state.currentRoundId = roundId;
    return true;
  }
  return false;
}

function getWinSetting(round, playerId, scope) {
  if (!round.winSettings) round.winSettings = {};
  if (!round.winSettings[scope]) round.winSettings[scope] = {};
  if (!round.winSettings[scope][playerId]) {
    round.winSettings[scope][playerId] = {
      handType: "PINGHU",
      quanqiuren: false,
      menqing: false,
    };
  }
  return round.winSettings[scope][playerId];
}

function setWinSetting(round, playerId, scope, next) {
  const current = getWinSetting(round, playerId, scope);
  round.winSettings[scope][playerId] = { ...current, ...next };
  touchRound(round);
  saveSession();
}

function getPenaltyStatus(round, playerId) {
  if (!round.penaltyStatus) round.penaltyStatus = {};
  if (!round.penaltyStatus[playerId]) {
    round.penaltyStatus[playerId] = {
      flowerPig: false,
      notReady: false,
    };
  }
  return round.penaltyStatus[playerId];
}

function setPenaltyStatus(round, playerId, next) {
  const current = getPenaltyStatus(round, playerId);
  round.penaltyStatus[playerId] = { ...current, ...next };
  touchRound(round);
  saveSession();
}

function createRound() {
  const roundId = `r-${Date.now()}`;
  const now = Date.now();
  const round = {
    id: roundId,
    openDice: [0, 0],
    openTarget: "-",
    cutPosition: "-",
    exchangeDie: 0,
    exchangeTarget: "-",
    winSettings: {},
    penaltyStatus: {},
    events: [],
    createdAt: now,
    updatedAt: now,
  };
  state.session.rounds.push(round);
  state.currentRoundId = roundId;
  saveSession();
  render();
}

function addLedgerEntry(entry) {
  state.session.ledger.push(entry);
  return entry.id;
}

function buildDeltaParts(entries) {
  const totals = {};
  getPlayers().forEach((p) => (totals[p.id] = 0));
  entries.forEach((e) => {
    totals[e.from] -= e.amount;
    totals[e.to] += e.amount;
  });
  return getPlayers()
    .map((p) => ({
      name: p.name || SEAT_LABEL[p.seat],
      delta: totals[p.id] || 0,
    }))
    .filter((p) => p.delta !== 0);
}


function computeTotals() {
  const totals = {};
  getPlayers().forEach((p) => (totals[p.id] = 0));
  state.session.ledger.forEach((e) => {
    totals[e.from] -= e.amount;
    totals[e.to] += e.amount;
  });
  return totals;
}

function computeTotalsForRound(roundId) {
  const totals = {};
  getPlayers().forEach((p) => (totals[p.id] = 0));
  state.session.ledger
    .filter((e) => e.roundId === roundId)
    .forEach((e) => {
      totals[e.from] -= e.amount;
      totals[e.to] += e.amount;
    });
  return totals;
}

function openTargetFromDice(sum) {
  if ([4, 8, 12].includes(sum)) return TEXT.up;
  if ([2, 6, 10].includes(sum)) return TEXT.down;
  if ([3, 7, 11].includes(sum)) return TEXT.across;
  if ([1, 5, 9].includes(sum)) return TEXT.self;
  return "-";
}

function exchangeTargetFromDie(val) {
  if ([1, 2].includes(val)) return TEXT.down;
  if ([3, 4].includes(val)) return TEXT.across;
  if ([5, 6].includes(val)) return TEXT.up;
  return "-";
}

function buildKongMeldedGrid(players) {
  const grid = document.getElementById("kong-melded-grid");
  if (!grid) return;
  grid.innerHTML = "";
  players.forEach((rowPlayer) => {
    const nameCell = document.createElement("div");
    nameCell.className = "name-cell name-pos";
    nameCell.textContent = rowPlayer.name || SEAT_LABEL[rowPlayer.seat];
    grid.appendChild(nameCell);

    const cell = document.createElement("div");
    cell.className = "kong-cell";
    players
      .filter((p) => p.id !== rowPlayer.id)
      .forEach((colPlayer) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kong-name-btn btn-neg";
        const label = colPlayer.name || SEAT_LABEL[colPlayer.seat];
        btn.textContent = `${label}(\u70B9\u6760)`;
        btn.addEventListener("click", () => {
          addKongWith({
            type: "MELDED",
            by: rowPlayer.id,
            from: colPlayer.id,
          });
        });
        cell.appendChild(btn);
      });
    const supp = document.createElement("button");
    supp.type = "button";
    supp.className = "kong-name-btn btn-pos";
    supp.textContent = "\u8865\u6760";
    supp.addEventListener("click", () => {
      addKongWith({ type: "SUPPLEMENT", by: rowPlayer.id });
    });
    cell.appendChild(supp);

    const conc = document.createElement("button");
    conc.type = "button";
    conc.className = "kong-name-btn btn-pos";
    conc.textContent = "\u6697\u6760";
    conc.addEventListener("click", () => {
      addKongWith({ type: "CONCEALED", by: rowPlayer.id });
    });
    cell.appendChild(conc);
    grid.appendChild(cell);
  });
}


function getKongCounts(round) {
  const counts = {};
  getPlayers().forEach((p) => {
    counts[p.id] = { melded: 0, supplement: 0, concealed: 0 };
  });
  if (!round) return counts;
  round.events
    .filter((e) => e.type === "kong" && e.byId)
    .forEach((e) => {
      const entry = counts[e.byId];
      if (!entry) return;
      if (e.kongType === "MELDED") entry.melded += 1;
      if (e.kongType === "SUPPLEMENT") entry.supplement += 1;
      if (e.kongType === "CONCEALED") entry.concealed += 1;
    });
  return counts;
}

function getKongBonus(counts, playerId) {
  const c = counts[playerId] || { melded: 0, supplement: 0, concealed: 0 };
  return c.melded * 1 + c.supplement * 1 + c.concealed * 2;
}

function buildWinSettings(playerId, scope) {
  const round = getCurrentRound();
  const setting = getWinSetting(round, playerId, scope);
  const wrap = document.createElement("div");
  wrap.className = "win-settings";

  const radios = document.createElement("div");
  radios.className = "hand-radios compact";
  [
    { value: "PINGHU", label: "\u5E73\u80E1" },
    { value: "PONGPONG", label: "\u5BF9\u5BF9\u80E1" },
    { value: "QINGYISE", label: "\u6E05\u4E00\u8272" },
    { value: "QING_PONGPONG", label: "\u6E05\u5BF9\u5BF9" },
  ].forEach((opt) => {
    const label = document.createElement("label");
    label.className = "check";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = `hand-${scope}-${playerId}`;
    input.value = opt.value;
    input.checked = setting.handType === opt.value;
    input.addEventListener("change", (e) => {
      if (!e.target.checked) return;
      setWinSetting(round, playerId, scope, { handType: opt.value });
    });
    label.appendChild(input);
    label.append(` ${opt.label}`);
    radios.appendChild(label);
  });

  const qqr = document.createElement("label");
  qqr.className = "check";
  const qqrInput = document.createElement("input");
  qqrInput.type = "checkbox";
  qqrInput.id = `qqr-${scope}-${playerId}`;
  qqrInput.checked = setting.quanqiuren;
  qqrInput.addEventListener("change", (e) => {
    setWinSetting(round, playerId, scope, { quanqiuren: e.target.checked });
  });
  qqr.appendChild(qqrInput);
  qqr.append(` \u5168\u7403\u4EBA`);

  const menqing = document.createElement("label");
  menqing.className = "check";
  const menqingInput = document.createElement("input");
  menqingInput.type = "checkbox";
  menqingInput.id = `menqing-${scope}-${playerId}`;
  menqingInput.checked = setting.menqing;
  menqingInput.addEventListener("change", (e) => {
    setWinSetting(round, playerId, scope, { menqing: e.target.checked });
  });
  menqing.appendChild(menqingInput);
  menqing.append(` \u95E8\u6E05`);

  wrap.appendChild(radios);
  wrap.appendChild(qqr);
  wrap.appendChild(menqing);
  return wrap;
}

function buildWinDiscardGrid(players, counts) {
  const grid = document.getElementById("win-discard-grid");
  if (!grid) return;
  grid.innerHTML = "";
  players.forEach((winner) => {
    const kongBonus = getKongBonus(counts, winner.id);
    const nameCell = document.createElement("div");
    nameCell.className = "win-name name-pos";
    const nameText = document.createElement("div");
    nameText.className = "win-name-text";
    nameText.textContent = `${winner.name || SEAT_LABEL[winner.seat]}(\u6760:${kongBonus})`;
    nameCell.appendChild(nameText);
    nameCell.appendChild(buildWinSettings(winner.id, "win"));
    grid.appendChild(nameCell);

    const cell = document.createElement("div");
    cell.className = "win-cell";
    players
      .filter((p) => p.id !== winner.id)
      .forEach((shooter) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kong-name-btn btn-neg";
        btn.textContent = `${shooter.name || SEAT_LABEL[shooter.seat]}(\u70B9\u70AE)`;
        btn.addEventListener("click", () => {
          const setting = getWinSetting(getCurrentRound(), winner.id, "win");
          addWinWith({
            winType: "DISCARD",
            winners: [winner.id],
            shooter: shooter.id,
            handType: setting.handType,
            quanqiuren: setting.quanqiuren,
            menqing: setting.menqing,
          });
        });
        cell.appendChild(btn);
      });
    const selfBtn = document.createElement("button");
    selfBtn.type = "button";
    selfBtn.className = "kong-name-btn btn-pos";
    selfBtn.textContent = "\u81EA\u6478";
    selfBtn.addEventListener("click", () => {
      const setting = getWinSetting(getCurrentRound(), winner.id, "win");
      addWinWith({
        winType: "SELF_DRAW",
        winners: [winner.id],
        shooter: null,
        handType: setting.handType,
        quanqiuren: setting.quanqiuren,
        menqing: setting.menqing,
      });
    });
    cell.appendChild(selfBtn);
    grid.appendChild(cell);
  });
}


function buildPenaltyGrid(players, counts) {
  const grid = document.getElementById("penalty-grid");
  if (!grid) return;
  grid.innerHTML = "";
  players.forEach((payer) => {
    const kongBonus = getKongBonus(counts, payer.id);
    const nameCell = document.createElement("div");
    nameCell.className = "win-name name-pos";
    const nameText = document.createElement("div");
    nameText.className = "win-name-text";
    nameText.textContent = `${payer.name || SEAT_LABEL[payer.seat]}(\u6760:${kongBonus})`;
    nameCell.appendChild(nameText);
    const settingsWrap = buildWinSettings(payer.id, "penalty");
    nameCell.appendChild(settingsWrap);
    grid.appendChild(nameCell);

    const cell = document.createElement("div");
    cell.className = "penalty-status";
    const status = getPenaltyStatus(getCurrentRound(), payer.id);
    if (status.flowerPig || status.notReady) {
      settingsWrap.style.display = "none";
    }

    const flower = document.createElement("label");
    flower.className = "check";
    const flowerInput = document.createElement("input");
    flowerInput.type = "checkbox";
    flowerInput.checked = status.flowerPig;
    flowerInput.addEventListener("change", (e) => {
      if (e.target.checked) {
        setPenaltyStatus(getCurrentRound(), payer.id, { flowerPig: true, notReady: false });
      } else {
        setPenaltyStatus(getCurrentRound(), payer.id, { flowerPig: false });
      }
      render();
    });
    flower.appendChild(flowerInput);
    flower.append(" 花猪");

    const notReady = document.createElement("label");
    notReady.className = "check";
    const notReadyInput = document.createElement("input");
    notReadyInput.type = "checkbox";
    notReadyInput.checked = status.notReady;
    notReadyInput.addEventListener("change", (e) => {
      if (e.target.checked) {
        setPenaltyStatus(getCurrentRound(), payer.id, { notReady: true, flowerPig: false });
      } else {
        setPenaltyStatus(getCurrentRound(), payer.id, { notReady: false });
      }
      render();
    });
    notReady.appendChild(notReadyInput);
    notReady.append(" 查大叫");

    cell.appendChild(flower);
    cell.appendChild(notReady);
    grid.appendChild(cell);
  });
}

function renderRoundMeta() {
  const round = getCurrentRound();
  if (!round) return;
  setText("open-target", round.openTarget || "-");
  setText("cut-position", round.cutPosition || "-");
  setText("exchange-target", round.exchangeTarget || "-");
  renderDiceRows();
}

function renderEvents() {
  const list = document.getElementById("event-list");
  list.innerHTML = "";
  const round = getCurrentRound();
  if (!round) return;
  for (let i = round.events.length - 1; i >= 0; i -= 1) {
    const e = round.events[i];
    const item = document.createElement("div");
    item.className = "list-item";
    const left = document.createElement("div");
    left.textContent = e.title;
    const right = document.createElement("div");
    const detail = document.createElement("div");
    if (e.detailParts && e.detailParts.length) {
      if (e.detailPrefix) {
        const prefix = document.createElement("span");
        prefix.textContent = e.detailPrefix + " | ";
        detail.appendChild(prefix);
      }
      e.detailParts.forEach((part, idx) => {
        const span = document.createElement("span");
        span.className = part.delta >= 0 ? "delta-pos" : "delta-neg";
        const sign = part.delta >= 0 ? "+" : "";
        span.textContent = `${part.name}${sign}${part.delta}`;
        detail.appendChild(span);
        if (idx < e.detailParts.length - 1) {
          detail.appendChild(document.createTextNode("，"));
        }
      });
    } else {
      detail.textContent = e.detail || "";
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn";
    btn.textContent = "\u64A4\u9500";
    btn.addEventListener("click", () => undoEvent(i));
    right.appendChild(detail);
    right.appendChild(btn);
    item.appendChild(left);
    item.appendChild(right);
    list.appendChild(item);
  }
}

function renderTotalsGroup(containerId, totals) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  wrap.innerHTML = "";
  getPlayers().forEach((p) => {
    const row = document.createElement("div");
    row.className = "total-row";
    const name = document.createElement("div");
    const playerName = p.name || `${SEAT_LABEL[p.seat]}(${TEXT.unnamed})`;
    const val = totals[p.id] || 0;
    name.textContent = playerName;
    if (val > 0) name.className = "score-pos";
    else if (val < 0) name.className = "score-neg";
    const score = document.createElement("div");
    score.textContent = val > 0 ? `+${val}` : val < 0 ? `${val}` : "0";
    score.className = val > 0 ? "score-pos" : val < 0 ? "score-neg" : "";
    row.appendChild(name);
    row.appendChild(score);
    wrap.appendChild(row);
  });
}

function renderTotals() {
  const round = getCurrentRound();
  const roundTotals = round ? computeTotalsForRound(round.id) : computeTotals();
  renderTotalsGroup("totals-round", roundTotals);
}

function render() {
  const players = getPlayers();
  buildKongMeldedGrid(players);
  const round = getCurrentRound();
  const counts = getKongCounts(round);
  buildWinDiscardGrid(players, counts);
  buildPenaltyGrid(players, counts);
  renderRoundMeta();
  renderEvents();
  renderTotals();
}

function ensureRound() {
  if (selectRoundFromUrl()) return;
  if (!getCurrentRound()) createRound();
}

function renderDiceRows() {
  const round = getCurrentRound();
  if (!round) return;
  const openRow1 = document.getElementById("open-dice-row");
  const openRow2 = document.getElementById("open-dice-row-2");
  const exchangeRow = document.getElementById("exchange-dice-row");
  if (!openRow1 || !openRow2 || !exchangeRow) return;

  openRow1.innerHTML = "";
  openRow2.innerHTML = "";
  exchangeRow.innerHTML = "";

  for (let i = 1; i <= 6; i += 1) {
    const btn1 = document.createElement("button");
    btn1.type = "button";
    btn1.className = "dice-btn" + (round.openDice[0] === i ? " active" : "");
    btn1.title = `\u70B9\u6570 ${i}`;
    const img1 = document.createElement("img");
    img1.src = DICE_IMAGES[i];
    img1.alt = `\u70B9\u6570 ${i}`;
    img1.className = "dice-img";
    btn1.appendChild(img1);
    btn1.addEventListener("click", () => setOpenDie(0, i));
    openRow1.appendChild(btn1);

    const btn2 = document.createElement("button");
    btn2.type = "button";
    btn2.className = "dice-btn" + (round.openDice[1] === i ? " active" : "");
    btn2.title = `\u70B9\u6570 ${i}`;
    const img2 = document.createElement("img");
    img2.src = DICE_IMAGES[i];
    img2.alt = `\u70B9\u6570 ${i}`;
    img2.className = "dice-img";
    btn2.appendChild(img2);
    btn2.addEventListener("click", () => setOpenDie(1, i));
    openRow2.appendChild(btn2);

    const btn3 = document.createElement("button");
    btn3.type = "button";
    btn3.className = "dice-btn" + (round.exchangeDie === i ? " active" : "");
    btn3.title = `\u70B9\u6570 ${i}`;
    const img3 = document.createElement("img");
    img3.src = DICE_IMAGES[i];
    img3.alt = `\u70B9\u6570 ${i}`;
    img3.className = "dice-img";
    btn3.appendChild(img3);
    btn3.addEventListener("click", () => setExchangeDie(i));
    exchangeRow.appendChild(btn3);
  }
}

function setOpenDie(index, value) {
  const round = getCurrentRound();
  if (!round) return;
  round.openDice[index] = value;
  const sum = round.openDice[0] + round.openDice[1];
  round.openTarget = openTargetFromDice(sum);
  if (round.openDice[0] && round.openDice[1]) {
    const smaller = Math.min(round.openDice[0], round.openDice[1]);
    round.cutPosition = `${smaller}`;
  } else {
    round.cutPosition = "-";
  }
  touchRound(round);
  saveSession();
  renderRoundMeta();
}

function setExchangeDie(value) {
  const round = getCurrentRound();
  if (!round) return;
  round.exchangeDie = value;
  round.exchangeTarget = exchangeTargetFromDie(value);
  touchRound(round);
  saveSession();
  renderRoundMeta();
}

function addKongWith({ type, by, from }) {
  const round = getCurrentRound();
  if (!round) return;
  const players = getPlayers();
  const byPlayer = getPlayerById(by);
  if (!byPlayer) return;

  if (type === "MELDED" && !from) {
    alert(TEXT.needShooter);
    return;
  }

  const entries = [];
  if (type === "MELDED") {
    entries.push({
      id: `l-${Date.now()}-${Math.random()}`,
      roundId: round.id,
      from,
      to: by,
      amount: 1,
      reason: "KONG_MELDED",
      instant: true,
      ts: Date.now(),
    });
  } else if (type === "SUPPLEMENT") {
    players
      .filter((p) => p.id !== by)
      .forEach((p) =>
        entries.push({
          id: `l-${Date.now()}-${Math.random()}`,
          roundId: round.id,
          from: p.id,
          to: by,
          amount: 1,
          reason: "KONG_SUPPLEMENT",
          instant: true,
          ts: Date.now(),
        })
      );
  } else if (type === "CONCEALED") {
    players
      .filter((p) => p.id !== by)
      .forEach((p) =>
        entries.push({
          id: `l-${Date.now()}-${Math.random()}`,
          roundId: round.id,
          from: p.id,
          to: by,
          amount: 2,
          reason: "KONG_CONCEALED",
          instant: true,
          ts: Date.now(),
        })
      );
  }

  const deltaParts = buildDeltaParts(entries);
  const ledgerIds = entries.map(addLedgerEntry);
  const detailPrefix = "";
  round.events.push({
    type: "kong",
    kongType: type,
    byId: by,
    ledgerIds,
    title: type === "MELDED" ? "\u660E\u6760" : type === "SUPPLEMENT" ? "\u8865\u6760" : "\u6697\u6760",
    detailPrefix,
    detailParts: deltaParts,
    ts: Date.now(),
  });
  touchRound(round);
  saveSession();
  render();
}

function addWinWith({ winType, winners, shooter, handType, quanqiuren, menqing }) {
  const round = getCurrentRound();
  if (!round) return;
  const base = HAND_VALUES[handType] || 0;
  const counts = getKongCounts(round);
  const winnerId = winners[0];
  const kongCount = counts[winnerId];
  const bonusMelded = kongCount.melded;
  const bonusSupp = kongCount.supplement;
  const bonusConc = kongCount.concealed;
  const bonus =
    bonusMelded * 1 +
    bonusSupp * 1 +
    bonusConc * 2 +
    (menqing ? 1 : 0) +
    (quanqiuren ? 1 : 0) +
    (winType === "SELF_DRAW" ? 1 : 0);
  const total = base + bonus;

  const players = getPlayers();
  const winnersLabel = winners
    .map((id) => getPlayerById(id)?.name || SEAT_LABEL[getPlayerById(id)?.seat])
    .join(" / ");
  const title = winType === "SELF_DRAW" ? "\u81EA\u6478" : "\u70B9\u70AE";

  const ledgerIds = [];
  const entries = [];
  winners.forEach((wId) => {
    if (winType === "DISCARD") {
      entries.push({
          id: `l-${Date.now()}-${Math.random()}`,
          roundId: round.id,
          from: shooter,
          to: wId,
          amount: total,
          reason: "WIN_BASE",
          instant: false,
          ts: Date.now(),
        });
    } else {
      players
        .filter((p) => p.id !== wId)
        .forEach((p) => {
          entries.push({
            id: `l-${Date.now()}-${Math.random()}`,
            roundId: round.id,
            from: p.id,
            to: wId,
            amount: total,
            reason: "WIN_BASE",
            instant: false,
            ts: Date.now(),
          });
        });
    }
  });

  entries.forEach((entry) => ledgerIds.push(addLedgerEntry(entry)));

  const detailPrefix = winType === "SELF_DRAW" ? `\u81EA\u6478` : "";
  const deltaParts = buildDeltaParts(entries);
  const shooterLabel = shooter
    ? getPlayerById(shooter)?.name || SEAT_LABEL[getPlayerById(shooter)?.seat]
    : "";
  const winnerLabel = winners[0]
    ? getPlayerById(winners[0])?.name || SEAT_LABEL[getPlayerById(winners[0])?.seat]
    : winnersLabel;

  round.events.push({
    type: "win",
    ledgerIds,
    title:
      winType === "DISCARD"
        ? `\u70B9\u70AE\uFF1A${shooterLabel}\u2192${winnerLabel}`
        : `\u81EA\u6478\uFF1A${winnersLabel}`,
    detailPrefix,
    detailParts: deltaParts,
    ts: Date.now(),
  });
  touchRound(round);
  saveSession();
  render();
}

function applyPenaltySettlement() {
  const round = getCurrentRound();
  if (!round) return;
  const counts = getKongCounts(round);
  const players = getPlayers();
  const statusMap = {};
  players.forEach((p) => {
    statusMap[p.id] = getPenaltyStatus(round, p.id);
  });

  const flowerPigs = players.filter((p) => statusMap[p.id].flowerPig);
  const notReady = players.filter((p) => statusMap[p.id].notReady);
  const ready = players.filter((p) => !statusMap[p.id].flowerPig && !statusMap[p.id].notReady);

  const ledgerIds = [];
  const entries = [];

  const penalized = [...flowerPigs, ...notReady];
  const refundKeys = new Set(
    (state.session.ledger || [])
      .filter((l) => l.roundId === round.id && l.reason === "REFUND_KONG" && l.refKongId)
      .map((l) => l.refKongId)
  );

  penalized.forEach((payer) => {
    (state.session.ledger || [])
      .filter(
        (l) =>
          l.roundId === round.id &&
          (l.reason === "KONG_MELDED" || l.reason === "KONG_SUPPLEMENT" || l.reason === "KONG_CONCEALED") &&
          l.to === payer.id
      )
      .forEach((l) => {
        if (refundKeys.has(l.id)) return;
        entries.push({
          id: `l-${Date.now()}-${Math.random()}`,
          roundId: round.id,
          from: payer.id,
          to: l.from,
          amount: l.amount,
          reason: "REFUND_KONG",
          refKongId: l.id,
          instant: false,
          ts: Date.now(),
        });
      });
  });

  flowerPigs.forEach((payer) => {
    players
      .filter((p) => !statusMap[p.id].flowerPig)
      .forEach((receiver) => {
        entries.push({
          id: `l-${Date.now()}-${Math.random()}`,
          roundId: round.id,
          from: payer.id,
          to: receiver.id,
          amount: 16,
          reason: "FLOWER_PIG",
          instant: false,
          ts: Date.now(),
        });
      });
  });

  notReady.forEach((payer) => {
    ready.forEach((receiver) => {
      const setting = getWinSetting(round, receiver.id, "penalty");
      const base = HAND_VALUES[setting.handType] || 0;
      const kongBonus = getKongBonus(counts, receiver.id);
      const total =
        base + (setting.quanqiuren ? 1 : 0) + (setting.menqing ? 1 : 0) + kongBonus;
      entries.push({
        id: `l-${Date.now()}-${Math.random()}`,
        roundId: round.id,
        from: payer.id,
        to: receiver.id,
        amount: total,
        reason: "NOT_READY",
        instant: false,
        ts: Date.now(),
      });
    });
  });

  if (!entries.length) return;
  entries.forEach((entry) => ledgerIds.push(addLedgerEntry(entry)));
  const deltaParts = buildDeltaParts(entries);
  const hasFlower = flowerPigs.length > 0;
  const hasNotReady = notReady.length > 0;
  const title =
    hasFlower && hasNotReady
      ? "\u7EC8\u5C40\u7F5A\u5206"
      : hasFlower
      ? "\u82B1\u732A\u8D54\u4ED8"
      : "\u67E5\u5927\u53EB";
  round.events.push({
    type: "penalty",
    ledgerIds,
    title,
    detailPrefix: "",
    detailParts: deltaParts,
    ts: Date.now(),
  });
  touchRound(round);
  saveSession();
  render();
}

function undoEvent(index) {
  const round = getCurrentRound();
  if (!round) return;
  const event = round.events[index];
  if (!event) return;
  if (event.ledgerIds?.length) {
    state.session.ledger = state.session.ledger.filter((l) => !event.ledgerIds.includes(l.id));
  }
  round.events.splice(index, 1);
  touchRound(round);
  saveSession();
  render();
}

function bind() {
  document.getElementById("btn-new-round").addEventListener("click", () => {
    createRound();
  });

  document.getElementById("btn-apply-penalty").addEventListener("click", () => {
    applyPenaltySettlement();
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    if (!confirm(TEXT.confirmReset)) return;
    let round = getCurrentRound();
    if (!round && state.session.rounds.length) {
      round = state.session.rounds[state.session.rounds.length - 1];
      state.currentRoundId = round.id;
    }
    if (!round) return;
    state.session.ledger = state.session.ledger.filter((l) => l.roundId !== round.id);
    round.openDice = [0, 0];
    round.openTarget = "-";
    round.cutPosition = "-";
    round.exchangeDie = 0;
    round.exchangeTarget = "-";
    round.winSettings = {};
    round.penaltyStatus = {};
    round.events = [];
    touchRound(round);
    saveSession();
    render();
  });

}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

ensureRound();
bind();
loadRemoteSession().then((remote) => {
  if (remote) {
    const merged = mergeSessions(state.session, remote);
    state.session = merged;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.session));
  }
  ensureRound();
  render();
});
registerServiceWorker();
