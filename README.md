# Session Tracker — Full-Stack Analytics & Session Management Platform

A production-deployed, full-stack web application for managing multi-user sessions, tracking financial transactions in real time, and surfacing business intelligence through an analytics dashboard. Built end-to-end from requirements definition through cloud deployment.

**Live Demo:** [poker-tracker-69fb7.web.app](https://poker-tracker-69fb7.web.app)

---

## Overview

Session Tracker solves a real operational problem: managing group financial activity across multiple sessions, reconciling individual balances, and providing actionable performance insights over time. The application handles data entry, real-time synchronization, automated settlement calculation, and cross-session reporting — all from a single-page interface.

The project was scoped and deployed independently, covering the full product lifecycle from problem definition and data modeling through frontend development, backend integration, and production deployment.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React.js (Hooks, useMemo, useEffect) |
| Styling | Tailwind CSS, Lucide Icons |
| Database | Firebase Firestore (NoSQL, real-time) |
| Hosting | Firebase Hosting |
| Architecture | Single-Page Application (SPA), PWA-ready |

---

## Key Features

### Real-Time Data Synchronization
Firestore `onSnapshot` listeners push live updates to all connected clients instantly — no polling, no refresh required. Changes made on one device are reflected across all active sessions in milliseconds.

### Automated Settlement Engine
A greedy debt-minimization algorithm computes the optimal set of transactions to settle all balances at session close. The engine handles floating-point precision, edge cases (unbalanced pots), and multi-party nets — reducing N player balances to the minimum number of transfers.

### Analytics Dashboard (MIS Layer)
- **KPI Cards:** Total sessions, all-time pot volume, top earner, most active participant
- **P&L Bar Chart:** Visual ranking of all players by net earnings across every session
- **Session History Table:** Sortable log of all recorded sessions with player count and pot size
- **Player Leaderboard:** Full cross-session stats including Sessions Played, Total Invested, Net P&L, Win Rate, ROI %, and Best Session

### Player Profile System
Each participant accumulates a persistent profile computed from historical session data — tracking performance metrics (win rate, ROI, biggest win/loss) and a full session-by-session history. No separate data collection required; profiles are derived directly from the transactions ledger.

### Operational Controls
- **Re-buy tracking** with full buy-in history per participant
- **Undo system** — any add, update, or delete action can be reversed within 8 seconds via a persistent toast
- **Session delete** with inline confirmation and undo support
- **CSV export** — generates a structured session report (player P&L, ROI, settlement instructions) ready for record keeping or further analysis

### Desktop-Optimized Interface
Collapsible sidebar navigation with three views (Session, Analytics, Players), sticky contextual top bar, and a responsive grid layout designed for large-screen productivity workflows.

---

## Architecture Decisions

**Firebase Firestore over a relational DB:** Session data is document-shaped (a session contains an array of player objects, each with a buy-in history). Firestore's document model fits this naturally and eliminates join complexity. The real-time listener API removes the need for a polling layer entirely.

**Derived analytics over a separate aggregation table:** Player profiles and cross-session stats are computed client-side via `useMemo` from the raw games collection. This avoids maintaining a second data model and keeps the write path simple — one document write per session update.

**Greedy settlement algorithm:** The minimum-transactions debt settlement problem can be solved exactly with a greedy approach when using a priority queue over debtors and creditors. The implementation runs in O(n log n) and is bounded by a safety counter to prevent infinite loops on floating-point edge cases.

---

## What This Project Demonstrates

- Translating a real operational problem into a technical architecture
- Full-stack ownership: data modeling, frontend development, cloud deployment
- React state management patterns (useMemo, useEffect, controlled inputs)
- NoSQL data modeling and real-time database design
- Business intelligence thinking: surfacing KPIs and metrics from raw transactional data
- Production deployment and hosting via Firebase
- UX decisions: undo systems, inline confirmations, responsive layout for desktop workflows

---

## Running Locally

```bash
git clone https://github.com/emandhar4/session-tracker.git
cd session-tracker
npm install
npm start
```

Requires a Firebase project with Firestore enabled. Add your config to `src/firebase.js`.

---

## Deployment

```bash
npm run build
firebase deploy
```
