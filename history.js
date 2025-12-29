const STORAGE_KEY = "xlch-session";
const SEAT_LABEL = {
  E: "\u7238",
  S: "\u5988",
  W: "\u6676\u6676",
  N: "\u7535",
};
const TEXT = {
  confirmClear: "\u786E\u5B9A\u6E05\u7A7A\u5386\u53F2\u6570\u636E\uFF1F",
  confirmDelete: "\u786E\u5B9A\u5220\u9664\u8BE5\u5C40\u8BB0\u5F55\uFF1F",
  empty: "\u6682\u65E0\u8BB0\u5F55",
  rangePrefix: "\u7EDF\u8BA1\u533A\u95F4\uFF1A",
  allRange: "\u7EDF\u8BA1\u5168\u90E8\u5386\u53F2\u8BB0\u5F55",
  open: "\u6253\u5F00",
  del: "\u5220\u9664",
};

function loadSession() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function saveSessionLocal(session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

function fetchSession() {
  return fetch("/api/session")
    .then((r) => r.json())
    .then((payload) => (payload && payload.ok ? payload.data : null))
    .catch(() => null);
}

function saveSessionRemote(session) {
  return fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(session),
  }).catch(() => {});
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDayRange(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59);
  const fmt = (d) =>
    d.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  return `${fmt(start)} - ${fmt(end)}`;
}

function parseDateInput(value) {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function inRange(ts, start, end) {
  if (!ts) return false;
  const t = new Date(ts).getTime();
  const s = start
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0).getTime()
    : null;
  const e = end
    ? new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59).getTime()
    : null;
  if (s && t < s) return false;
  if (e && t > e) return false;
  return true;
}

function getPlayers(session) {
  return (
    session.players || [
      { id: "p-E", name: SEAT_LABEL.E, seat: "E" },
      { id: "p-S", name: SEAT_LABEL.S, seat: "S" },
      { id: "p-W", name: SEAT_LABEL.W, seat: "W" },
      { id: "p-N", name: SEAT_LABEL.N, seat: "N" },
    ]
  );
}

function computeRoundTotals(session, roundId) {
  const totals = {};
  getPlayers(session).forEach((p) => (totals[p.id] = 0));
  (session.ledger || [])
    .filter((l) => l.roundId === roundId)
    .forEach((l) => {
      totals[l.from] -= l.amount;
      totals[l.to] += l.amount;
    });
  return totals;
}

function renderTotals(container, players, totals) {
  container.innerHTML = "";
  if (!players.length) {
    container.textContent = TEXT.empty;
    return;
  }
  players.forEach((p) => {
    const row = document.createElement("div");
    row.className = "total-row";
    const name = document.createElement("div");
    const playerName = p.name || SEAT_LABEL[p.seat];
    const val = totals[p.id] || 0;
    name.textContent = playerName;
    if (val > 0) name.className = "score-pos";
    else if (val < 0) name.className = "score-neg";
    const score = document.createElement("div");
    score.textContent = val > 0 ? `+${val}` : val < 0 ? `${val}` : "0";
    score.className = val > 0 ? "score-pos" : val < 0 ? "score-neg" : "";
    row.appendChild(name);
    row.appendChild(score);
    container.appendChild(row);
  });
}

function renderHistory(session, range) {
  const list = document.getElementById("history-list");
  const summary = document.getElementById("today-summary");
  const allSummary = document.getElementById("all-summary");
  const rangeEl = document.getElementById("today-range");
  const allRangeEl = document.getElementById("all-range");
  if (!list || !summary || !allSummary) return;

  const rounds = (session.rounds || [])
    .filter((r) => (r.events || []).length > 0)
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt);
  const players = getPlayers(session);
  const todayTotals = {};
  const allTotals = {};
  players.forEach((p) => (todayTotals[p.id] = 0));
  players.forEach((p) => (allTotals[p.id] = 0));

  list.innerHTML = "";
  const today = new Date();
  if (rangeEl) rangeEl.textContent = `${TEXT.rangePrefix}${formatDayRange(today)}`;

  if (allRangeEl) {
    if (range && (range.start || range.end)) {
      const startText = range.start
        ? formatDayRange(range.start).split(" - ")[0]
        : "\u4E0D\u9650";
      const endText = range.end
        ? formatDayRange(range.end).split(" - ")[1]
        : "\u4E0D\u9650";
      allRangeEl.textContent = `${TEXT.rangePrefix}${startText} - ${endText}`;
    } else {
      allRangeEl.textContent = TEXT.allRange;
    }
  }

  if (!rounds.length) {
    list.textContent = TEXT.empty;
  }

  rounds.forEach((round, idx) => {
    const totals = computeRoundTotals(session, round.id);
    if (round.createdAt && sameDay(new Date(round.createdAt), today)) {
      players.forEach((p) => {
        todayTotals[p.id] += totals[p.id] || 0;
      });
    }
    if (!range || inRange(round.createdAt, range.start, range.end)) {
      players.forEach((p) => {
        allTotals[p.id] += totals[p.id] || 0;
      });
    }

    const item = document.createElement("div");
    item.className = "list-item";

    const left = document.createElement("div");
    left.textContent = `\u7B2C ${rounds.length - idx} \u5C40 \u00B7 ${formatDate(
      round.createdAt
    )}`;

    const right = document.createElement("div");
    const link = document.createElement("a");
    link.className = "btn";
    link.href = `index.html?round=${encodeURIComponent(round.id)}`;
    link.textContent = TEXT.open;
    const del = document.createElement("button");
    del.className = "btn danger";
    del.textContent = TEXT.del;
    del.addEventListener("click", () => {
      if (!confirm(TEXT.confirmDelete)) return;
      session.rounds = (session.rounds || []).filter((r) => r.id !== round.id);
      session.ledger = (session.ledger || []).filter((l) => l.roundId !== round.id);
      saveSessionLocal(session);
      saveSessionRemote(session);
      renderHistory(session, range);
    });
    right.appendChild(link);
    right.appendChild(del);

    item.appendChild(left);
    item.appendChild(right);
    list.appendChild(item);

    const detail = document.createElement("div");
    detail.className = "totals";
    renderTotals(detail, players, totals);
    list.appendChild(detail);
  });

  renderTotals(summary, players, todayTotals);
  renderTotals(allSummary, players, allTotals);
}

function renderEmpty() {
  const list = document.getElementById("history-list");
  const summary = document.getElementById("today-summary");
  const allSummary = document.getElementById("all-summary");
  const rangeEl = document.getElementById("today-range");
  const allRangeEl = document.getElementById("all-range");
  if (list) list.textContent = TEXT.empty;
  if (summary) summary.textContent = TEXT.empty;
  if (allSummary) allSummary.textContent = TEXT.empty;
  if (rangeEl) rangeEl.textContent = "";
  if (allRangeEl) allRangeEl.textContent = "";
}

function main() {
  const range = { start: null, end: null };
  const applyRange = (session) => renderHistory(session, range);

  fetchSession().then((remote) => {
    if (remote) {
      saveSessionLocal(remote);
      applyRange(remote);
    } else {
      const local = loadSession();
      if (local) applyRange(local);
      else renderEmpty();
    }
  });

  const btn = document.getElementById("btn-clear-history");
  if (btn) {
    btn.addEventListener("click", () => {
      if (!confirm(TEXT.confirmClear)) return;
      const session = { rounds: [], ledger: [], players: getPlayers({}) };
      saveSessionLocal(session);
      saveSessionRemote(session);
      applyRange(session);
    });
  }

  const btnApply = document.getElementById("btn-apply-range");
  const btnClear = document.getElementById("btn-clear-range");
  const inputStart = document.getElementById("range-start");
  const inputEnd = document.getElementById("range-end");

  if (btnApply) {
    btnApply.addEventListener("click", () => {
      range.start = parseDateInput(inputStart?.value);
      range.end = parseDateInput(inputEnd?.value);
      const local = loadSession();
      if (local) applyRange(local);
    });
  }

  if (btnClear) {
    btnClear.addEventListener("click", () => {
      if (inputStart) inputStart.value = "";
      if (inputEnd) inputEnd.value = "";
      range.start = null;
      range.end = null;
      const local = loadSession();
      if (local) applyRange(local);
    });
  }

}

main();
