🚀 Day 16/21 (Advanced Backend & System Design) — CQRS → Analytics Query System

Problem

One database has two very different jobs:

Customers → place orders → [ Database ] ← big reports ← Dashboard

Writing needs correct data. Reading needs fast answers. One set of tables struggles to do both.

With CQRS:

Orders → Write DB → outbox → Projector → Read DB → Dashboard

The concept

1. Commands change data and check the rules. Queries only read.
2. The order and its event are saved in one transaction, so no event is lost.
3. A projector turns events into ready-made views: sales per hour, top products, customer summary.
4. The read side is a little behind. You must measure that lag.
5. The read model can be deleted and rebuilt, because the write side is the source of truth.

Definitions

CQRS: one model for writing, another for reading. It does not need event sourcing.
Projection: code that turns events into a view.
Eventual consistency: the read side can be old for a moment, but it catches up.
Idempotent: the same event twice changes the result only once.

The Project

A simulated online store with Node.js, TypeScript, PostgreSQL and React. I paused the projector: orders still worked, the charts became stale and the lag grew. I resumed it and it caught up. Then I deleted the read model and rebuilt it from the events. Cancelled orders and duplicate events are handled and tested.

Real log lines (simulated data):

[CQRS] [projector] PAUSED. Orders still work, but the charts will now become stale
[CQRS] [projector] Paused: 632 events waiting, read side is 14.5 s behind
[CQRS] [projector] RESUMED. Catching up from the bookmark
[CQRS] [projector] READ MODEL DELETED. The write side still has every order
[CQRS] [projector] REBUILD finished: 217202 events in 14.1 s

What I learned: CQRS is not free. Reads are fast because the work was done earlier, and you must plan for old data. For a small app, a good index may be enough.

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day16-advancedbackend-systemdesign

#SystemDesign #Backend #CQRS #PostgreSQL #NodeJS #DistributedSystems
