import React, { useEffect, useMemo, useState } from 'react';
import { db } from './firebase'; 
import { 
  collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc,
  query, orderBy, increment, arrayUnion 
} from 'firebase/firestore';
import { Trash2, Plus, DollarSign, Users, Receipt, AlertCircle, History, Trophy, RotateCcw, Wallet, ArrowRight, User, CheckCircle2, Check, Lock } from 'lucide-react';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const formatMoney = (n) => `$${round2(n).toFixed(2)}`;

export default function App() {
  const [games, setGames] = useState([]);
  const [activeGameId, setActiveGameId] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [newName, setNewName] = useState('');
  const [newBuyIn, setNewBuyIn] = useState('');
  const [newGameName, setNewGameName] = useState('');
  const [settledTxns, setSettledTxns] = useState({}); 

  useEffect(() => {
    const q = query(collection(db, "games"), orderBy("createdAt", "desc"));
    return onSnapshot(q, (snapshot) => {
      const gamesData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setGames(gamesData);
      if (!activeGameId && gamesData.length > 0) setActiveGameId(gamesData[0].id);
    });
  }, [activeGameId]);

  useEffect(() => {
    const q = query(collection(db, "leaderboard"), orderBy("totalProfit", "desc"));
    return onSnapshot(q, (snapshot) => {
      setLeaderboard(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
  }, []);

  const activeGame = useMemo(() => games.find((g) => g.id === activeGameId) || null, [games, activeGameId]);
  const players = activeGame?.players || [];
  const isFinalized = activeGame?.status === 'finalized';

  const enrichedPlayers = useMemo(() => {
    return players.map((p) => {
      const totalIn = round2((p.buyIns || []).reduce((sum, b) => sum + (Number(b.amount) || 0), 0));
      return { ...p, totalIn, net: round2((Number(p.cashOut) || 0) - totalIn) };
    });
  }, [players]);

  const totals = useMemo(() => {
    const totalIn = round2(enrichedPlayers.reduce((sum, p) => sum + p.totalIn, 0));
    const totalOut = round2(enrichedPlayers.reduce((sum, p) => sum + (Number(p.cashOut) || 0), 0));
    return { totalIn, totalOut, diff: round2(totalOut - totalIn) };
  }, [enrichedPlayers]);

  const isBalanced = Math.abs(totals.diff) < 0.01;

  const settlements = useMemo(() => {
    const debtors = []; const creditors = [];
    enrichedPlayers.forEach(p => {
      if (p.net < -0.01) debtors.push({ name: p.name, amount: Math.abs(p.net) });
      else if (p.net > 0.01) creditors.push({ name: p.name, amount: p.net });
    });
    const results = [];
    const d = JSON.parse(JSON.stringify(debtors));
    const c = JSON.parse(JSON.stringify(creditors));
    let dIdx = 0, cIdx = 0;
    while (dIdx < d.length && cIdx < c.length) {
      const pay = round2(Math.min(d[dIdx].amount, c[cIdx].amount));
      const txnId = `txn-${activeGameId}-${d[dIdx].name}-${c[cIdx].name}-${pay}-${dIdx}-${cIdx}`;
      results.push({ id: txnId, from: d[dIdx].name, to: c[cIdx].name, amount: pay });
      d[dIdx].amount -= pay; c[cIdx].amount -= pay;
      if (d[dIdx].amount <= 0) dIdx++;
      if (c[cIdx].amount <= 0) cIdx++;
    }
    return results;
  }, [enrichedPlayers, activeGameId]);

  // --- ACTIONS ---
  async function finalizeGame() {
    if (!isBalanced) return alert("The pot is not balanced! Fix cash-outs first.");
    if (window.confirm("Finalize this game? This will update all-time leaderboards and lock the ledger.")) {
      try {
        await updateDoc(doc(db, "games", activeGameId), { status: 'finalized' });
        for (const player of enrichedPlayers) {
            const playerRef = doc(db, "leaderboard", player.name.toLowerCase().trim());
            await setDoc(playerRef, {
                name: player.name,
                totalProfit: increment(player.net),
                gamesPlayed: increment(1)
            }, { merge: true });
        }
        alert("Game Finalized! Stats updated.");
      } catch (e) { console.error(e); }
    }
  }

  async function deleteGame(id, e) {
    e.stopPropagation();
    const gameToDelete = games.find(g => g.id === id);
    if (!gameToDelete) return;

    if (window.confirm("Delete this game? This will REVERSE the stats in the Hall of Fame.")) {
      try {
        // REVERSE STATS LOGIC
        if (gameToDelete.status === 'finalized' && gameToDelete.players) {
          for (const player of gameToDelete.players) {
            const tIn = round2((player.buyIns || []).reduce((s, b) => s + (Number(b.amount) || 0), 0));
            const pNet = round2((Number(player.cashOut) || 0) - tIn);
            const pRef = doc(db, "leaderboard", player.name.toLowerCase().trim());
            await setDoc(pRef, { totalProfit: increment(-pNet), gamesPlayed: increment(-1) }, { merge: true });
          }
        }
        await deleteDoc(doc(db, "games", id));
        if (activeGameId === id) setActiveGameId(null);
      } catch (e) { console.error(e); }
    }
  }

  async function createGame() {
    const id = `game-${Date.now()}`;
    await setDoc(doc(db, "games", id), {
      name: newGameName || new Date().toLocaleDateString(),
      createdAt: new Date().toISOString(),
      status: 'in_progress',
      players: []
    });
    setNewGameName(''); setActiveGameId(id);
    setSettledTxns({});
  }

  const toggleSettle = (txnId) => setSettledTxns(prev => ({ ...prev, [txnId]: !prev[txnId] }));

  async function addPlayer() {
    if (!newName.trim() || !activeGameId) return;
const p = { id: `p-${Date.now()}`, name: newName, buyIns: [{ id: `b1`, amount: Number(newBuyIn) || 5 }], cashOut: 0 };
    await updateDoc(doc(db, "games", activeGameId), { players: arrayUnion(p) });
    setNewName(''); setNewBuyIn('');
  }

  async function updateBuyIn(pId, val) {
    if (isFinalized) return;
    const updated = players.map(p => {
      if (p.id === pId) {
        const nb = [...p.buyIns]; nb[0].amount = Number(val); return { ...p, buyIns: nb };
      }
      return p;
    });
    await updateDoc(doc(db, "games", activeGameId), { players: updated });
  }

  async function handleCashOut(pId, val) {
    if (isFinalized) return;
    const updated = players.map(p => p.id === pId ? { ...p, cashOut: Number(val) } : p);
    await updateDoc(doc(db, "games", activeGameId), { players: updated });
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-6 font-sans text-slate-900">
      <div className="max-w-[1440px] mx-auto space-y-6">
        
        {/* Dashboard Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Stakes</p>
            <p className="text-3xl font-black italic">{formatMoney(totals.totalIn)}</p>
          </div>
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex items-center justify-between">
            <div>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Book Balance</p>
                <p className={`text-2xl font-black italic ${isBalanced ? 'text-green-600' : 'text-orange-500'}`}>
                    {isBalanced ? "Balanced" : formatMoney(totals.diff)}
                </p>
            </div>
            {isBalanced && <CheckCircle2 className="text-green-600" size={28}/>}
          </div>
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Current Winner</p>
            <p className="text-lg font-black text-green-600 truncate">{[...enrichedPlayers].sort((a,b)=>b.net-a.net)[0]?.name || "N/A"}</p>
          </div>
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col justify-center">
            {isFinalized ? (
                <div className="bg-slate-100 py-3 rounded-2xl flex items-center justify-center gap-2 text-slate-400 font-black text-[10px] uppercase">
                    <Lock size={14}/> Session Finalized
                </div>
            ) : (
                <button 
                    disabled={!isBalanced || players.length === 0}
                    onClick={finalizeGame} 
                    className={`w-full text-[10px] font-black uppercase tracking-widest py-3 rounded-2xl transition-all ${isBalanced && players.length > 0 ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-100 text-slate-300'}`}
                >
                    Finalize & Save
                </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100 text-left">
              <h3 className="text-[10px] font-black uppercase text-slate-300 mb-4 tracking-tighter">History</h3>
              <input className="w-full text-xs bg-slate-50 border-none p-3 rounded-2xl mb-2 outline-none" placeholder="Session Name" value={newGameName} onChange={e => setNewGameName(e.target.value)}/>
              <button onClick={createGame} className="w-full bg-slate-900 text-white text-xs py-3 rounded-2xl font-black uppercase mb-4">Start New</button>
              <div className="space-y-2 max-h-[400px] overflow-y-auto">
                {games.map(g => (
                  <div key={g.id} onClick={() => setActiveGameId(g.id)} className={`group flex justify-between items-center p-4 rounded-2xl border transition-all cursor-pointer ${activeGameId === g.id ? 'border-slate-900 bg-slate-50' : 'border-transparent hover:bg-slate-50'}`}>
                    <div className="truncate">
                      <p className="text-xs font-black truncate uppercase">{g.name}</p>
                      <p className="text-[8px] font-black text-slate-400">{new Date(g.createdAt).toLocaleDateString()}</p>
                    </div>
                    <button onClick={(e) => deleteGame(g.id, e)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500"><Trash2 size={14}/></button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-[40px] shadow-sm border border-slate-100 p-10 relative">
            <h2 className="text-2xl font-black italic tracking-tighter uppercase mb-10 text-left">Active Ledger</h2>
            {!isFinalized && (
                <div className="flex gap-3 mb-10 bg-slate-50 p-5 rounded-3xl">
                    <input className="flex-1 bg-white border-none rounded-2xl px-5 py-4 text-sm" placeholder="Player Name" value={newName} onChange={e => setNewName(e.target.value)} />
                    <input className="w-28 bg-white border-none rounded-2xl px-5 py-4 text-sm" type="number" placeholder="$ Buy" value={newBuyIn} onChange={e => setNewBuyIn(e.target.value)} />
                    <button onClick={addPlayer} className="bg-slate-900 text-white px-10 rounded-2xl font-black hover:scale-105 transition-transform"><Plus/></button>
                </div>
            )}
            <table className={`w-full ${isFinalized ? 'opacity-70' : ''}`}>
              <thead>
                <tr className="text-[10px] font-black text-slate-300 uppercase border-b border-slate-50">
                  <th className="pb-6 text-left">Player</th>
                  <th className="pb-6 text-left">Total In</th>
                  <th className="pb-6 text-left">Cash Out</th>
                  <th className="pb-6 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {enrichedPlayers.map(p => (
                  <tr key={p.id}>
                    <td className="py-6 text-left">
                        <p className="font-black text-slate-800 text-lg leading-none">{p.name}</p>
                        {!isFinalized && <button onClick={() => {
                          const a = prompt("Rebuy:"); if(a) updateDoc(doc(db,"games",activeGameId),{players:players.map(pl=>pl.id===p.id?{...pl,buyIns:[...pl.buyIns,{id:Date.now(),amount:Number(a)}]}:pl)});
                        }} className="text-[9px] font-black text-slate-400 mt-2 uppercase tracking-widest">Rebuy +</button>}
                    </td>
                    <td className="py-6 text-left font-black text-lg text-slate-900">
                        $ <input disabled={isFinalized} className="w-16 bg-transparent outline-none" type="number" value={p.buyIns[0].amount} onChange={(e)=>updateBuyIn(p.id,e.target.value)}/>
                    </td>
                    <td className="py-6 text-left">
                      <div className="flex items-center bg-slate-50 w-32 rounded-2xl px-4 py-3 font-black text-lg">
                        $ <input disabled={isFinalized} className="w-full bg-transparent focus:ring-0" type="number" value={p.cashOut} onChange={(e)=>handleCashOut(p.id,e.target.value)} />
                      </div>
                    </td>
                    <td className={`py-6 text-right font-black italic text-xl ${p.net >= 0 ? 'text-green-500' : 'text-red-400'}`}>
                      {p.net > 0 ? "+" : ""}{formatMoney(p.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-3">
            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100 sticky top-6">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-6 text-left">Checklist</h3>
              <div className="space-y-4">
                {settlements.map((s) => {
                  const done = settledTxns[s.id];
                  return (
                    <div key={s.id} className={`p-5 rounded-3xl border text-left ${done ? 'bg-green-50 border-green-100 opacity-60' : 'bg-slate-50/50'}`}>
                        <div className="flex justify-between items-start mb-3">
                            <div className={`text-sm ${done ? 'line-through' : ''}`}>
                                <p className="font-black text-red-400 uppercase">{s.from}</p>
                                <p className="text-[8px] font-black text-slate-300 uppercase py-0.5">Pays</p>
                                <p className="font-black text-slate-800 uppercase">{s.to}</p>
                            </div>
                            <p className="text-2xl font-black italic">{formatMoney(s.amount)}</p>
                        </div>
                        <button onClick={() => toggleSettle(s.id)} className={`w-full py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 ${done ? 'bg-green-600 text-white' : 'bg-white border text-slate-400'}`}>
                            {done ? <><Check size={14}/> Paid</> : "Mark Paid"}
                        </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white p-10 rounded-[50px] shadow-sm border border-slate-100">
            <h2 className="text-3xl font-black italic tracking-tighter uppercase mb-10 text-left">Hall of Fame</h2>
          <table className="w-full text-left">
            <thead>
              <tr className="text-[10px] font-black text-slate-300 uppercase border-b pb-5">
                <th className="pb-6">Player</th>
                <th className="pb-6">Events</th>
                <th className="pb-6">Profit</th>
                <th className="pb-6 text-right">Avg Return</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {leaderboard.map((p) => (
                <tr key={p.id}>
                  <td className="py-6 font-black text-lg">{p.name}</td>
                  <td className="py-6 font-bold text-slate-400">{p.gamesPlayed || 0}</td>
                  <td className={`py-6 font-black italic text-lg ${p.totalProfit >= 0 ? 'text-green-500' : 'text-red-400'}`}>
                    {p.totalProfit > 0 ? "+" : ""}{formatMoney(p.totalProfit)}
                  </td>
                  <td className="py-6 text-right font-black text-slate-400 text-lg">{formatMoney(p.totalProfit / (p.gamesPlayed || 1))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}