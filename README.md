# Day 16/21: CQRS → Analytics Query System

A small online store that shows **CQRS** (Command Query Responsibility Segregation): one model for writing data safely, another shaped only for fast reading.

- **Write side:** PostgreSQL with normalised tables and business rules (place order, cancel order).
- **Read side:** a second PostgreSQL with ready-made answers (sales per hour, top products, customer summary).
- **Between them:** an outbox and a worker called the projector. You can pause it, delete the read model, and rebuild it from the dashboard.

All data in this project is **simulated**.

> New to the topic? Start with [docs/CONCEPT.md](docs/CONCEPT.md).

<!-- ============ ADD YOUR SCREENSHOTS AND VIDEO HERE ============ -->
**Video:** _add link here_

**Screenshots:** _add images here, for example `![Projector paused](docs/images/paused.png)`_
<!-- ============================================================ -->

## Architecture

```mermaid
flowchart LR
  UI[Dashboard]
  LG[Load generator<br/>simulated customers]

  subgraph W[Write side]
    CA[Command API]
    WDB[(Write DB<br/>orders, items, stock<br/>+ outbox)]
  end

  P[Projector]

  subgraph R[Read side]
    RDB[(Read DB<br/>ready-made views)]
    QA[Query API]
  end

  UI -- place / cancel order --> CA
  LG -- place / cancel order --> CA
  CA -- one transaction --> WDB
  WDB -- new events --> P
  P -- update views + bookmark --> RDB
  RDB --> QA
  QA -- charts --> UI
  UI -. pause / resume / delete .-> P
```

| Service | Job | Database it uses |
|---|---|---|
| `command-api` | Changes orders. Also runs the "report on the write tables" for the comparison | write only |
| `query-api` | Answers questions for the charts | read only |
| `projector` | Moves events from the outbox to the read model, measures the lag | both |
| `loadgen` | Creates simulated history, then simulates live customers | write (history) and command API (live) |
| `web` | nginx: serves the dashboard and forwards `/api/...` | none |

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS) or Docker Engine with the Compose plugin (Linux). Nothing else.

**Windows:** start Docker Desktop, then open PowerShell. **macOS:** start Docker Desktop, then open Terminal. **Linux:** open a terminal (add `sudo` if your user is not in the `docker` group).

```bash
git clone https://github.com/Tejas-lab-source/day16-advancedbackend-systemdesign.git
```

```bash
cd day16-advancedbackend-systemdesign
```

```bash
docker compose up --build
```

Open **http://localhost:8080**. The first start creates 200,000 simulated orders, so the numbers grow for a while. Wait until the log says `[loadgen] Load generator ready`.

| I want to | Command |
|---|---|
| Stop, keep the data | `docker compose --profile tools down` |
| Stop and delete all data | `docker compose --profile tools down -v` |
| Follow the story in the logs | `docker compose logs -f --no-log-prefix command-api projector query-api` |
| Check the health of all services | `docker compose ps` |

`--profile tools` also stops the small test database, if you ran the tests.

Settings are optional. Copy `.env.example` to `.env` to change the port, the number of orders or the speed.

## Try the failure demo

**In the dashboard**

1. Click **Start customers**. Orders grow on both sides.
2. Click **Pause projector**. The write side keeps growing. The read side stops, the charts are marked "Stale", and the lag grows.
3. Click **Place order**. The order is saved, but the read side still shows the old number.
4. Click **Resume projector**. The lag falls to about zero.
5. Click **Delete read model**. The charts are empty. The write side is not touched.
6. Click **Rebuild read model**. The projector reads all events again and the charts come back.

**With one command** (the system must be running). It does the same steps, delivers old events twice, and fails if any number is wrong:

```bash
docker compose run --rm demo
```

**A harder failure:** stop the worker for real, then start it again. It continues from its bookmark.

```bash
docker compose kill projector
```

```bash
docker compose start projector
```

## Tests

The tests use a real PostgreSQL in memory, separate from the demo data:

```bash
docker compose run --build --rm tests
```

They cover the business rules, cancelled orders, duplicate events, wrong event order, a crash in the middle of a batch, a transaction that commits late, two projectors at once, and the whole failure demo. GitHub Actions runs them, then starts the full system and runs the demo command.

## Measured query times

The same three reports, 50 runs each, with 200,101 simulated orders and no other traffic. Measured on a 4-core Linux cloud machine (Intel Xeon 2.10 GHz, 15 GB memory). **Your numbers will be different.**

| Report | Write tables (median / p95) | Read model (median / p95) |
|---|---|---|
| Sales per hour | 18.77 / 28.87 ms | 0.95 / 1.07 ms |
| Top products | 77.05 / 93.64 ms | 0.64 / 1.13 ms |
| Top customers | 46.64 / 58.50 ms | 0.61 / 1.96 ms |

Median means the middle value. p95 means 95% of the runs were this fast or faster. Repeat it with:

```bash
docker compose run --rm bench
```

Is it fair? Both databases use the same image and settings. The write tables have indexes made for these reports (see `backend/sql/write-schema.sql`). The time is measured inside each API, around the database call. The read model is faster because the adding was done earlier, by the projector. That work is not free, it only moved.

## Folder structure

```
backend/
  sql/                    the two database schemas
  src/command/            write side: place-order, cancel-order, outbox, direct reports
  src/projector/          outbox-reader, apply-events (the projection), projector (pause, rebuild)
  src/query/              read side: ready-made reports, read your own writes
  src/loadgen/            simulated history and simulated customers
  src/shared/             database, logging, event types, report types
  scripts/                demo.ts (failure demo) and bench.ts (measured times)
  test/                   tests on a real PostgreSQL
frontend/                 React dashboard and nginx config
docs/                     CONCEPT, SPEECH, DEMO, LINKEDIN_POST
compose.yaml              everything together
```

**Tech:** Node.js 26 (LTS), TypeScript, Fastify, PostgreSQL 18, React, Vite, Recharts. Node runs the TypeScript files directly, so the backend has no build step.

## Known limits

- **No message broker.** The projector reads the outbox table directly. This is enough for one read model and easy to understand. With many readers you would send the events to a broker such as Kafka.
- **The outbox is never cleaned.** The rebuild needs all events. A real system would delete old events and rebuild from the write tables.
- **The charts are empty during a rebuild.** A real system builds a new copy next to the old one, then switches.
- **One projector works at a time.** More copies are safe, but they wait for each other.
- **Names are copied.** Changing a customer or product name is not built. It would need its own event.
- **A bad event stops the projector.** It retries forever and the lag grows. A real system would move it aside and alert someone.
- **Placing an order twice by accident** (double click, network retry) creates two orders. A real API would use an idempotency key.
- **No login.** The dashboard can delete the read model, so the port is open only on your own computer.
- Hours are shown in UTC. The pause is kept in memory, so restarting the projector resumes it.
