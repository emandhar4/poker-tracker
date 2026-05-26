import React, { useEffect, useMemo, useState } from 'react';
import { db } from './firebase';
import {
  collection, doc, onSnapshot, updateDoc,
  query, orderBy, arrayUnion, addDoc, serverTimestamp, deleteDoc, setDoc
} from 'firebase/firestore';
import {
  Plus, ChevronDown, X, RefreshCw, Trophy, Users,
  DollarSign, TrendingUp, Download, BarChart2, UserCircle, Menu, Trash2, RotateCcw
} from 'lucide-react';

// ─── Helpers ────────────────────────────────────────────────────────────────
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const fmt = (n) => `$${round2(n).toFixed(2)}`;
const fmtDate = (ts) =>
  ts?.toDate?.()?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) || '—';

// ─── Shared Components ───────────────────────────────────────────────────────
function StatCard({ label, value, sub, color = 'text-slate-900', icon }) {
  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
      <div className="flex items-center gap-1.5 text-slate-400 text-xs font-bold uppercase tracking-widest mb-2">
        {icon}{label}
      </div>
      <div className={`text-2xl font-black ${color}`}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function BarRow({ label, value, max }) {
  const pct = max > 0 ? (Math.abs(value) / max) * 100 : 0;
  const color = value >= 0 ? 'bg-emerald-500' : 'bg-red-400';
  return (
    <div className="flex items-center gap-3">
      <div className="w-24 text-xs font-bold text-slate-600 truncate text-right flex-shrink-0">{label}</div>
      <div className="flex-1 bg-slate-100 rounded-full h-7 relative overflow-hidden">
        <div
          className={`h-full rounded-full ${color} transition-all duration-500`}
          style={{ width: `${Math.max(pct, 2)}%` }}
        />
        <span className="absolute inset-0 flex items-center px-3 text-xs font-black text-white">
          {value > 0 ? '+' : ''}{fmt(value)}
        </span>
      </div>
    </div>
  );
}

// ─── Main App ────────────────────────────────────────────────────────────────
export default function App() {
  const [games, setGames] = useState([]);
  const [activeGameId, setActiveGameId] = useState(null);
  const [view, setView] = useState('session'); // 'session' | 'analytics' | 'players'
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [undoToast, setUndoToast] = useState(null);

  // Session form state
  const [newName, setNewName] = useState('');
  const [newBuyIn, setNewBuyIn] = useState('');
  const [showNewGame, setShowNewGame] = useState(false);
  const [newGameName, setNewGameName] = useState('');
  const [defaultBuyIn, setDefaultBuyIn] = useState('20');
  const [expandedPlayer, setExpandedPlayer] = useState(null);
  const [rebuyAmounts, setRebuyAmounts] = useState({});

  // ── Firebase listener ──
  useEffect(() => {
    const q = query(collection(db, 'games'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      setGames(data);
      if (data.length > 0 && !activeGameId) setActiveGameId(data[0].id);
    });
  }, [activeGameId]);

  // ── Session computed values ──
  const activeGame = useMemo(() => games.find((g) => g.id === activeGameId), [games, activeGameId]);
  const players = activeGame?.players || [];

  const enrichedPlayers = useMemo(() =>
    players.map((p) => {
      const totalIn = round2(p.buyIns.reduce((s, b) => s + round2(b.amount), 0));
      const cashOut = round2(p.cashOut || 0);
      return { ...p, totalIn, cashOut, net: round2(cashOut - totalIn) };
    }), [players]);

  const totals = useMemo(() => {
    const tin = round2(enrichedPlayers.reduce((s, p) => s + p.totalIn, 0));
    const tout = round2(enrichedPlayers.reduce((s, p) => s + p.cashOut, 0));
    return { tin, tout, diff: round2(tout - tin) };
  }, [enrichedPlayers]);

  const settlements = useMemo(() => {
    if (Math.abs(totals.diff) > 0.01 || enrichedPlayers.length === 0) return [];
    let debtors = enrichedPlayers.filter((p) => p.net < -0.01).map((p) => ({ n: p.name, a: Math.abs(p.net) }));
    let creditors = enrichedPlayers.filter((p) => p.net > 0.01).map((p) => ({ n: p.name, a: p.net }));
    const txns = [];
    let safety = 0;
    while (debtors.length > 0 && creditors.length > 0 && safety++ < 100) {
      let d = debtors[0], c = creditors[0];
      let amt = round2(Math.min(d.a, c.a));
      if (amt > 0) txns.push({ from: d.n, to: c.n, amt });
      d.a = round2(d.a - amt); c.a = round2(c.a - amt);
      if (d.a < 0.01) debtors.shift();
      if (c.a < 0.01) creditors.shift();
    }
    return txns;
  }, [enrichedPlayers, totals.diff]);

  // ── Cross-session player stats ──
  const playerStats = useMemo(() => {
    const stats = {};
    games.forEach((game) => {
      (game.players || []).forEach((p) => {
        const totalIn = round2((p.buyIns || []).reduce((s, b) => s + round2(b.amount), 0));
        const cashOut = round2(p.cashOut || 0);
        const net = round2(cashOut - totalIn);
        if (!stats[p.name]) {
          stats[p.name] = {
            name: p.name, sessions: 0, totalNet: 0, totalIn: 0,
            wins: 0, losses: 0, biggestWin: 0, biggestLoss: 0, history: [],
          };
        }
        const s = stats[p.name];
        s.sessions++;
        s.totalNet = round2(s.totalNet + net);
        s.totalIn = round2(s.totalIn + totalIn);
        if (net > 0) { s.wins++; s.biggestWin = Math.max(s.biggestWin, net); }
        if (net < 0) { s.losses++; s.biggestLoss = Math.min(s.biggestLoss, net); }
        s.history.push({ gameName: game.name || 'Session', net, totalIn, cashOut, date: game.createdAt });
      });
    });
    return Object.values(stats).sort((a, b) => b.totalNet - a.totalNet);
  }, [games]);

  const globalStats = useMemo(() => {
    const totalPot = round2(games.reduce((s, g) =>
      s + (g.players || []).reduce((ps, p) =>
        ps + (p.buyIns || []).reduce((bs, b) => bs + b.amount, 0), 0), 0));
    return {
      totalPot,
      sessionCount: games.length,
      topPlayer: playerStats[0],
      mostActive: [...playerStats].sort((a, b) => b.sessions - a.sessions)[0],
    };
  }, [games, playerStats]);

  // ── Undo helper ──
  function pushUndo(description, undoFn) {
    if (undoToast?.timer) clearTimeout(undoToast.timer);
    const timer = setTimeout(() => setUndoToast(null), 8000);
    setUndoToast({ description, undoFn, timer });
  }

  async function handleUndo() {
    if (!undoToast) return;
    clearTimeout(undoToast.timer);
    await undoToast.undoFn();
    setUndoToast(null);
  }

  // ── Firebase actions ──
  async function createGame() {
    if (!newGameName.trim()) return;
    const ref = await addDoc(collection(db, 'games'), {
      name: newGameName,
      defaultBuyIn: Number(defaultBuyIn) || 20,
      createdAt: serverTimestamp(),
      players: [],
    });
    setActiveGameId(ref.id);
    setNewGameName(''); setDefaultBuyIn('20');
    setShowNewGame(false); setView('session');
  }

  async function deleteGame(gameId) {
    const game = games.find((g) => g.id === gameId);
    if (!game) return;
    if (activeGameId === gameId) {
      const remaining = games.filter((g) => g.id !== gameId);
      setActiveGameId(remaining.length > 0 ? remaining[0].id : null);
    }
    await deleteDoc(doc(db, 'games', gameId));
    setConfirmDeleteId(null);
    // Undo: restore the deleted document
    pushUndo(`Deleted "${game.name || 'Session'}"`, async () => {
      await setDoc(doc(db, 'games', gameId), game);
      setActiveGameId(gameId);
    });
  }

  async function addPlayer() {
    if (!newName.trim() || !activeGameId) return;
    const snapshot = [...players];
    const buyInAmt = Number(newBuyIn) || activeGame?.defaultBuyIn || 20;
    const p = { id: `p${Date.now()}`, name: newName, buyIns: [{ amount: buyInAmt, at: Date.now() }], cashOut: 0 };
    await updateDoc(doc(db, 'games', activeGameId), { players: arrayUnion(p) });
    setNewName(''); setNewBuyIn('');
    pushUndo(`Added ${p.name}`, async () => {
      await updateDoc(doc(db, 'games', activeGameId), { players: snapshot });
    });
  }

  async function handleCashOut(id, val) {
    const snapshot = [...players];
    const updated = players.map((p) => (p.id === id ? { ...p, cashOut: Number(val) } : p));
    await updateDoc(doc(db, 'games', activeGameId), { players: updated });
    const playerName = players.find((p) => p.id === id)?.name || 'Player';
    pushUndo(`Cash out updated for ${playerName}`, async () => {
      await updateDoc(doc(db, 'games', activeGameId), { players: snapshot });
    });
  }

  async function addRebuy(playerId) {
    const snapshot = [...players];
    const amount = Number(rebuyAmounts[playerId]) || activeGame?.defaultBuyIn || 20;
    const updated = players.map((p) =>
      p.id === playerId ? { ...p, buyIns: [...p.buyIns, { amount, at: Date.now() }] } : p);
    await updateDoc(doc(db, 'games', activeGameId), { players: updated });
    setRebuyAmounts((prev) => ({ ...prev, [playerId]: '' }));
    const playerName = players.find((p) => p.id === playerId)?.name || 'Player';
    pushUndo(`Re-buy added for ${playerName}`, async () => {
      await updateDoc(doc(db, 'games', activeGameId), { players: snapshot });
    });
  }

  async function removePlayer(playerId) {
    const snapshot = [...players];
    const playerName = players.find((p) => p.id === playerId)?.name || 'Player';
    const updated = players.filter((p) => p.id !== playerId);
    await updateDoc(doc(db, 'games', activeGameId), { players: updated });
    pushUndo(`Removed ${playerName}`, async () => {
      await updateDoc(doc(db, 'games', activeGameId), { players: snapshot });
    });
  }

  function exportSessionCSV() {
    if (!activeGame || enrichedPlayers.length === 0) return;
    const rows = [
      [`Session Report: ${activeGame.name || 'Session'}`],
      [`Date: ${fmtDate(activeGame.createdAt)}`],
      [],
      ['Player', 'Buy-Ins', 'Total Invested', 'Cash Out', 'Net P&L', 'ROI %'],
      ...enrichedPlayers.map((p) => {
        const roi = p.totalIn > 0 ? ((p.net / p.totalIn) * 100).toFixed(1) : '—';
        return [p.name, p.buyIns.length, p.totalIn, p.cashOut, p.net, `${roi}%`];
      }),
      [],
      ['', '', `Total In: ${totals.tin}`, `Total Out: ${totals.tout}`, `Diff: ${totals.diff}`, ''],
      [],
      ['Settlements'],
      ...settlements.map((s) => [`${s.from} → ${s.to}`, fmt(s.amt)]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeGame.name || 'session').replace(/\s+/g, '-')}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const isBalanced = Math.abs(totals.diff) < 0.01;
  const biggestWin = enrichedPlayers.length ? Math.max(...enrichedPlayers.map((p) => p.net)) : 0;
  const maxNet = playerStats.length ? Math.max(...playerStats.map((p) => Math.abs(p.totalNet))) : 1;

  // ────────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">

      {/* ══ SIDEBAR ══════════════════════════════════════════════════════════ */}
      <div className={`${sidebarOpen ? 'w-64' : 'w-16'} flex-shrink-0 bg-white border-r border-slate-100 flex flex-col transition-all duration-300 overflow-hidden`}>

        {/* Brand */}
        <div className={`py-4 border-b border-slate-100 flex-shrink-0 flex items-center ${sidebarOpen ? 'px-4 gap-3' : 'justify-center px-0'}`}>
          {sidebarOpen && (
            <>
              <div className="flex-shrink-0 bg-slate-900 text-white w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black">ST</div>
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight">Session Tracker</div>
                <div className="text-xs text-slate-400 font-bold">v2.0</div>
              </div>
            </>
          )}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="text-slate-400 hover:text-slate-900 transition-all flex-shrink-0 p-1.5 rounded-lg hover:bg-slate-100"
          >
            <Menu size={18} />
          </button>
        </div>

        {/* Navigation */}
        <div className="px-2 py-3 space-y-1 flex-shrink-0">
          {[
            { id: 'session', label: 'Session', icon: <DollarSign size={16} /> },
            { id: 'analytics', label: 'Analytics', icon: <BarChart2 size={16} /> },
            { id: 'players', label: 'Players', icon: <UserCircle size={16} /> },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setView(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all ${
                view === item.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              {item.icon}
              {sidebarOpen && <span>{item.label}</span>}
            </button>
          ))}
        </div>

        {/* Sessions list */}
        {sidebarOpen && (
          <div className="flex-1 overflow-y-auto px-2 pb-2">
            <div className="flex items-center justify-between px-3 py-2 mb-1">
              <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Sessions</span>
              <button onClick={() => setShowNewGame(true)} className="text-slate-400 hover:text-slate-900 transition-all">
                <Plus size={14} />
              </button>
            </div>
            {games.map((g) => (
              <div key={g.id} className="mb-0.5">
                {confirmDeleteId === g.id ? (
                  /* Inline delete confirmation */
                  <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-100">
                    <p className="text-xs font-bold text-red-700 mb-2">Delete "{g.name || 'Session'}"?</p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => deleteGame(g.id)}
                        className="flex-1 bg-red-500 text-white text-xs font-black py-1 rounded-lg hover:bg-red-600 transition-all"
                      >Yes, delete</button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="flex-1 bg-white border border-slate-200 text-slate-600 text-xs font-black py-1 rounded-lg hover:bg-slate-50 transition-all"
                      >Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className={`group flex items-center rounded-xl transition-all ${
                    g.id === activeGameId && view === 'session' ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}>
                    <button
                      onClick={() => { setActiveGameId(g.id); setView('session'); }}
                      className="flex-1 text-left px-3 py-2 min-w-0"
                    >
                      <div className="text-sm font-bold text-slate-700 truncate">{g.name || 'Session'}</div>
                      <div className="text-xs text-slate-400">{fmtDate(g.createdAt)} · {(g.players || []).length} players</div>
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(g.id); }}
                      className="opacity-0 group-hover:opacity-100 mr-2 text-slate-300 hover:text-red-500 transition-all flex-shrink-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {games.length === 0 && <p className="text-xs text-slate-300 px-3 py-2">No sessions yet</p>}
          </div>
        )}

        {/* New Session CTA */}
        <div className="p-3 border-t border-slate-100 flex-shrink-0">
          <button
            onClick={() => setShowNewGame(true)}
            className="w-full flex items-center gap-2 bg-slate-900 text-white rounded-xl py-2.5 text-sm font-bold hover:bg-black transition-all justify-center"
          >
            <Plus size={15} />
            {sidebarOpen && 'New Session'}
          </button>
        </div>
      </div>

      {/* ══ MAIN CONTENT ═════════════════════════════════════════════════════ */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Top bar */}
        <div className="bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div>
            <h2 className="font-black text-lg">
              {view === 'session' && (activeGame?.name || 'Session')}
              {view === 'analytics' && 'Analytics Dashboard'}
              {view === 'players' && 'Player Profiles'}
            </h2>
            <p className="text-xs text-slate-400 font-bold">
              {view === 'session' && activeGame && `${fmtDate(activeGame.createdAt)} · ${enrichedPlayers.length} players`}
              {view === 'analytics' && `${games.length} sessions · ${playerStats.length} unique players`}
              {view === 'players' && `${playerStats.length} players tracked across ${games.length} sessions`}
            </p>
          </div>
          {view === 'session' && activeGame && (
            <button
              onClick={exportSessionCSV}
              className="flex items-center gap-2 border border-slate-200 text-slate-600 px-4 py-2 rounded-xl text-sm font-bold hover:bg-slate-50 transition-all"
            >
              <Download size={14} /> Export CSV
            </button>
          )}
        </div>

        {/* Scrollable page body */}
        <div className="flex-1 overflow-y-auto p-6">

          {/* ══ SESSION VIEW ══════════════════════════════════════════════════ */}
          {view === 'session' && activeGame && (
            <div className="space-y-6">
              {/* KPI row */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <StatCard label="Total Pot" value={fmt(totals.tin)} icon={<DollarSign size={14} />} />
                <StatCard label="Players" value={enrichedPlayers.length} icon={<Users size={14} />} />
                <StatCard label="Biggest Win" value={fmt(biggestWin)} icon={<Trophy size={14} />} color="text-emerald-600" />
                <StatCard
                  label="Balance"
                  value={isBalanced ? 'Balanced ✓' : `Off ${fmt(totals.diff)}`}
                  icon={<TrendingUp size={14} />}
                  color={isBalanced ? 'text-emerald-600' : 'text-orange-500'}
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                {/* Player table */}
                <div className="xl:col-span-2 bg-white rounded-2xl shadow-sm p-6 border border-slate-100">
                  {/* Add player form */}
                  <div className="flex gap-2 mb-6">
                    <input
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-slate-400 transition-all"
                      placeholder="Player name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
                    />
                    <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 w-28">
                      <span className="text-slate-400 font-bold mr-1 text-sm">$</span>
                      <input
                        type="number"
                        className="w-full bg-transparent outline-none font-bold text-sm"
                        placeholder={String(activeGame.defaultBuyIn || 20)}
                        value={newBuyIn}
                        onChange={(e) => setNewBuyIn(e.target.value)}
                      />
                    </div>
                    <button onClick={addPlayer} className="bg-slate-900 text-white px-4 rounded-xl hover:bg-black transition-all flex items-center">
                      <Plus size={16} />
                    </button>
                  </div>

                  {/* Column headers */}
                  {enrichedPlayers.length > 0 && (
                    <div className="flex items-center gap-3 px-4 pb-2 text-xs font-black text-slate-300 uppercase tracking-widest">
                      <div className="flex-1">Player</div>
                      <div className="w-28 text-right">Cash Out</div>
                      <div className="w-20 text-right">Net P&L</div>
                      <div className="w-14 text-right">ROI</div>
                      <div className="w-5"></div>
                    </div>
                  )}

                  {enrichedPlayers.length === 0 ? (
                    <div className="text-center py-16 text-slate-300">
                      <Users size={36} className="mx-auto mb-3 opacity-20" />
                      <p className="text-sm font-bold">No players yet — add one above</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {enrichedPlayers.map((p) => {
                        const roi = p.totalIn > 0 ? ((p.net / p.totalIn) * 100).toFixed(0) : 0;
                        return (
                          <div key={p.id} className="border border-slate-100 rounded-xl overflow-hidden">
                            <div className="flex items-center gap-3 px-4 py-3">
                              <div className="flex-1 min-w-0">
                                <div className="font-bold text-sm text-slate-800 truncate">{p.name}</div>
                                <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                                  In: <span className="font-bold text-slate-600">{fmt(p.totalIn)}</span>
                                  {p.buyIns.length > 1 && (
                                    <span className="bg-orange-100 text-orange-600 font-bold px-1.5 py-0.5 rounded-full text-xs">{p.buyIns.length}x</span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center bg-slate-50 rounded-xl px-3 py-1.5 border border-slate-200 font-mono text-sm w-28">
                                <span className="text-slate-400 mr-1">$</span>
                                <input
                                  type="number"
                                  className="w-full bg-transparent outline-none font-bold"
                                  placeholder="0"
                                  value={p.cashOut || ''}
                                  onChange={(e) => handleCashOut(p.id, e.target.value)}
                                />
                              </div>
                              <div className={`font-black text-sm w-20 text-right ${p.net >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                                {p.net > 0 ? '+' : ''}{fmt(p.net)}
                              </div>
                              <div className={`text-xs font-black w-14 text-right ${Number(roi) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                {Number(roi) > 0 ? '+' : ''}{roi}%
                              </div>
                              <button
                                onClick={() => setExpandedPlayer(expandedPlayer === p.id ? null : p.id)}
                                className="text-slate-300 hover:text-slate-600 transition-all w-5 flex-shrink-0"
                              >
                                <ChevronDown size={16} style={{ transform: expandedPlayer === p.id ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />
                              </button>
                            </div>

                            {/* Expanded row */}
                            {expandedPlayer === p.id && (
                              <div className="bg-slate-50 border-t border-slate-100 px-4 py-3">
                                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2">Buy-in History</p>
                                {p.buyIns.map((b, i) => (
                                  <div key={i} className="text-xs flex justify-between text-slate-500 py-0.5">
                                    <span className="text-slate-400">Buy-in {i + 1}</span>
                                    <span className="font-bold text-slate-700">{fmt(b.amount)}</span>
                                  </div>
                                ))}
                                <div className="flex gap-2 mt-3 pt-3 border-t border-slate-200">
                                  <div className="flex items-center bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-sm flex-1">
                                    <span className="text-slate-400 mr-1 font-bold">$</span>
                                    <input
                                      type="number"
                                      className="w-full bg-transparent outline-none font-bold"
                                      placeholder={String(activeGame.defaultBuyIn || 20)}
                                      value={rebuyAmounts[p.id] || ''}
                                      onChange={(e) => setRebuyAmounts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                    />
                                  </div>
                                  <button onClick={() => addRebuy(p.id)} className="flex items-center gap-1.5 bg-slate-900 text-white px-3 py-1.5 rounded-xl text-xs font-bold hover:bg-black transition-all">
                                    <RefreshCw size={11} /> Re-buy
                                  </button>
                                  <button onClick={() => removePlayer(p.id)} className="text-red-400 hover:text-red-600 px-2 transition-all">
                                    <X size={14} />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Settlement panel */}
                <div className="bg-slate-900 rounded-2xl p-6 text-white shadow-xl h-fit">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4 pb-3 border-b border-white/10">Settlement Engine</h3>
                  <div className="space-y-3">
                    {settlements.map((s, i) => (
                      <div key={i} className="bg-white/5 rounded-xl p-3 border border-white/5">
                        <div className="text-xs font-bold mb-1">
                          <span className="text-red-400">{s.from}</span>
                          <span className="mx-2 text-white/30">pays</span>
                          <span className="text-emerald-400">{s.to}</span>
                        </div>
                        <div className="font-mono font-black text-lg">{fmt(s.amt)}</div>
                      </div>
                    ))}
                    {settlements.length === 0 && (
                      <div className="py-10 text-center text-xs font-bold text-white/20 uppercase tracking-widest">
                        {enrichedPlayers.length === 0 ? 'Add players to begin' : isBalanced ? 'All settled up!' : 'Waiting for balance...'}
                      </div>
                    )}
                  </div>
                  {enrichedPlayers.length > 0 && (
                    <div className="mt-6 pt-4 border-t border-white/10 space-y-2">
                      <div className="flex justify-between text-xs"><span className="text-slate-500">Total In</span><span className="font-bold">{fmt(totals.tin)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-slate-500">Total Out</span><span className="font-bold">{fmt(totals.tout)}</span></div>
                      <div className={`flex justify-between text-xs font-black pt-1 border-t border-white/10 ${isBalanced ? 'text-emerald-400' : 'text-orange-400'}`}>
                        <span>Difference</span><span>{fmt(totals.diff)}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Empty session state */}
          {view === 'session' && !activeGame && (
            <div className="text-center py-24">
              <div className="text-6xl mb-4">🃏</div>
              <h2 className="text-xl font-black text-slate-400 mb-2">No Sessions Yet</h2>
              <p className="text-slate-400 text-sm mb-6">Create your first session to get started</p>
              <button onClick={() => setShowNewGame(true)} className="bg-slate-900 text-white px-6 py-3 rounded-xl font-bold hover:bg-black transition-all">
                + New Session
              </button>
            </div>
          )}

          {/* ══ ANALYTICS VIEW ════════════════════════════════════════════════ */}
          {view === 'analytics' && (
            <div className="space-y-6">
              {/* Global KPIs */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <StatCard label="Total Sessions" value={globalStats.sessionCount} icon={<DollarSign size={14} />} />
                <StatCard label="All-Time Pot" value={fmt(globalStats.totalPot)} icon={<TrendingUp size={14} />} />
                <StatCard
                  label="Top Earner"
                  value={globalStats.topPlayer?.name || '—'}
                  sub={globalStats.topPlayer ? fmt(globalStats.topPlayer.totalNet) : ''}
                  icon={<Trophy size={14} />}
                  color="text-emerald-600"
                />
                <StatCard
                  label="Most Active"
                  value={globalStats.mostActive?.name || '—'}
                  sub={globalStats.mostActive ? `${globalStats.mostActive.sessions} sessions` : ''}
                  icon={<Users size={14} />}
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* All-time P&L bar chart */}
                <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
                  <h3 className="font-black text-sm mb-1">All-Time Net P&L</h3>
                  <p className="text-xs text-slate-400 mb-5">Total winnings / losses across all sessions</p>
                  {playerStats.length === 0 ? (
                    <p className="text-slate-300 text-sm text-center py-8">No data yet</p>
                  ) : (
                    <div className="space-y-3">
                      {playerStats.map((p) => (
                        <BarRow key={p.name} label={p.name} value={p.totalNet} max={maxNet} />
                      ))}
                    </div>
                  )}
                </div>

                {/* Session history table */}
                <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
                  <h3 className="font-black text-sm mb-1">Session History</h3>
                  <p className="text-xs text-slate-400 mb-5">Summary of all recorded sessions</p>
                  {games.length === 0 ? (
                    <p className="text-slate-300 text-sm text-center py-8">No sessions yet</p>
                  ) : (
                    <div>
                      <div className="flex items-center gap-3 text-xs font-black text-slate-300 uppercase tracking-widest pb-2 border-b border-slate-100">
                        <div className="flex-1">Session</div>
                        <div className="w-16 text-right">Players</div>
                        <div className="w-20 text-right">Pot</div>
                        <div className="w-20 text-right">Date</div>
                      </div>
                      {games.map((g) => {
                        const pot = round2((g.players || []).reduce((s, p) =>
                          s + (p.buyIns || []).reduce((bs, b) => bs + b.amount, 0), 0));
                        return (
                          <div
                            key={g.id}
                            onClick={() => { setActiveGameId(g.id); setView('session'); }}
                            className="flex items-center gap-3 py-3 border-b border-slate-50 cursor-pointer hover:bg-slate-50 rounded-xl px-2 -mx-2 transition-all"
                          >
                            <div className="flex-1 font-bold text-sm text-slate-700 truncate">{g.name || 'Session'}</div>
                            <div className="w-16 text-right text-sm text-slate-500 font-bold">{(g.players || []).length}</div>
                            <div className="w-20 text-right text-sm font-black text-slate-800">{fmt(pot)}</div>
                            <div className="w-20 text-right text-xs text-slate-400">{fmtDate(g.createdAt)}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Leaderboard */}
                <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm xl:col-span-2">
                  <h3 className="font-black text-sm mb-1">Player Leaderboard</h3>
                  <p className="text-xs text-slate-400 mb-5">Ranked by all-time net earnings — click a row to view full profile</p>
                  {playerStats.length === 0 ? (
                    <p className="text-slate-300 text-sm text-center py-8">No player data yet</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-xs font-black text-slate-300 uppercase tracking-widest border-b border-slate-100">
                            <th className="pb-3 text-left w-8">Rank</th>
                            <th className="pb-3 text-left">Player</th>
                            <th className="pb-3 text-right">Sessions</th>
                            <th className="pb-3 text-right">Invested</th>
                            <th className="pb-3 text-right">Net P&L</th>
                            <th className="pb-3 text-right">Win Rate</th>
                            <th className="pb-3 text-right">ROI</th>
                            <th className="pb-3 text-right">Best Win</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {playerStats.map((p, i) => {
                            const winRate = p.sessions > 0 ? ((p.wins / p.sessions) * 100).toFixed(0) : 0;
                            const roi = p.totalIn > 0 ? ((p.totalNet / p.totalIn) * 100).toFixed(1) : 0;
                            return (
                              <tr
                                key={p.name}
                                onClick={() => setView('players')}
                                className="hover:bg-slate-50 cursor-pointer transition-all"
                              >
                                <td className="py-3 text-slate-400 font-black">#{i + 1}</td>
                                <td className="py-3 font-black text-slate-800">{p.name}</td>
                                <td className="py-3 text-right text-slate-500 font-bold">{p.sessions}</td>
                                <td className="py-3 text-right text-slate-500 font-bold">{fmt(p.totalIn)}</td>
                                <td className={`py-3 text-right font-black ${p.totalNet >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                                  {p.totalNet > 0 ? '+' : ''}{fmt(p.totalNet)}
                                </td>
                                <td className="py-3 text-right font-bold text-slate-500">{winRate}%</td>
                                <td className={`py-3 text-right font-black ${Number(roi) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {Number(roi) > 0 ? '+' : ''}{roi}%
                                </td>
                                <td className="py-3 text-right font-bold text-emerald-500">{fmt(p.biggestWin)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ══ PLAYER PROFILES VIEW ══════════════════════════════════════════ */}
          {view === 'players' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {playerStats.length === 0 ? (
                <div className="col-span-3 text-center py-24 text-slate-300">
                  <UserCircle size={40} className="mx-auto mb-3 opacity-20" />
                  <p className="text-sm font-bold">No player data yet — complete a session first</p>
                </div>
              ) : (
                playerStats.map((p, i) => {
                  const winRate = p.sessions > 0 ? ((p.wins / p.sessions) * 100).toFixed(0) : 0;
                  const roi = p.totalIn > 0 ? ((p.totalNet / p.totalIn) * 100).toFixed(1) : 0;
                  const medals = ['🥇', '🥈', '🥉'];
                  const medalBg = ['bg-yellow-50 text-yellow-700', 'bg-slate-100 text-slate-600', 'bg-orange-50 text-orange-600'];
                  return (
                    <div key={p.name} className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm flex flex-col gap-4">
                      {/* Header */}
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-black flex-shrink-0 ${i < 3 ? medalBg[i] : 'bg-slate-50 text-slate-500'}`}>
                          {i < 3 ? medals[i] : `#${i + 1}`}
                        </div>
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 truncate">{p.name}</div>
                          <div className="text-xs text-slate-400">{p.sessions} session{p.sessions !== 1 ? 's' : ''}</div>
                        </div>
                        <div className={`ml-auto text-right font-black flex-shrink-0 ${p.totalNet >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                          {p.totalNet > 0 ? '+' : ''}{fmt(p.totalNet)}
                        </div>
                      </div>

                      {/* Stat pills */}
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { label: 'Win Rate', value: `${winRate}%`, color: Number(winRate) >= 50 ? 'text-emerald-600' : 'text-red-500' },
                          { label: 'ROI', value: `${Number(roi) > 0 ? '+' : ''}${roi}%`, color: Number(roi) >= 0 ? 'text-emerald-600' : 'text-red-500' },
                          { label: 'Invested', value: fmt(p.totalIn), color: 'text-slate-700' },
                        ].map((stat) => (
                          <div key={stat.label} className="bg-slate-50 rounded-xl p-2.5 text-center">
                            <div className={`font-black text-sm ${stat.color}`}>{stat.value}</div>
                            <div className="text-xs text-slate-400 mt-0.5">{stat.label}</div>
                          </div>
                        ))}
                      </div>

                      {/* Session history */}
                      <div>
                        <p className="text-xs font-black text-slate-300 uppercase tracking-widest mb-2">Session History</p>
                        <div className="space-y-1.5">
                          {p.history.map((h, j) => (
                            <div key={j} className="flex items-center justify-between text-xs">
                              <span className="text-slate-500 truncate">{h.gameName}</span>
                              <span className={`font-black ml-2 flex-shrink-0 ${h.net >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                                {h.net > 0 ? '+' : ''}{fmt(h.net)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Best / worst */}
                      {(p.biggestWin > 0 || p.biggestLoss < 0) && (
                        <div className="pt-3 border-t border-slate-50 grid grid-cols-2 gap-2">
                          {p.biggestWin > 0 && (
                            <div>
                              <div className="text-xs text-slate-400">Best Session</div>
                              <div className="font-black text-emerald-500 text-sm">{fmt(p.biggestWin)}</div>
                            </div>
                          )}
                          {p.biggestLoss < 0 && (
                            <div>
                              <div className="text-xs text-slate-400">Worst Session</div>
                              <div className="font-black text-red-500 text-sm">{fmt(p.biggestLoss)}</div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

        </div>
      </div>

      {/* ══ UNDO TOAST ════════════════════════════════════════════════════════ */}
      {undoToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-slate-800 text-white px-5 py-3 rounded-2xl shadow-2xl z-50 border border-white/10">
          <RotateCcw size={14} className="text-slate-400 flex-shrink-0" />
          <span className="text-sm font-bold whitespace-nowrap">{undoToast.description}</span>
          <button
            onClick={handleUndo}
            className="bg-white text-slate-900 text-xs font-black px-3 py-1.5 rounded-xl hover:bg-slate-100 transition-all ml-1"
          >
            Undo
          </button>
          <button onClick={() => setUndoToast(null)} className="text-slate-500 hover:text-white transition-all ml-1">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ══ NEW SESSION MODAL ═════════════════════════════════════════════════ */}
      {showNewGame && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setShowNewGame(false)}>
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-lg font-black">New Session</h2>
              <button onClick={() => setShowNewGame(false)} className="text-slate-400 hover:text-slate-700 transition-all"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-slate-400 uppercase tracking-widest block mb-1.5">Session Name</label>
                <input
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-slate-400 transition-all"
                  placeholder="e.g. Friday Night"
                  value={newGameName}
                  onChange={(e) => setNewGameName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && createGame()}
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-black text-slate-400 uppercase tracking-widest block mb-1.5">Default Buy-In</label>
                <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
                  <span className="text-slate-400 font-bold mr-1">$</span>
                  <input
                    type="number"
                    className="w-full bg-transparent outline-none text-sm font-bold"
                    placeholder="20"
                    value={defaultBuyIn}
                    onChange={(e) => setDefaultBuyIn(e.target.value)}
                  />
                </div>
              </div>
              <button
                onClick={createGame}
                disabled={!newGameName.trim()}
                className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold hover:bg-black transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Create Session
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
