# CQRS from zero

## 1. The problem

Think of a restaurant.

The **kitchen** needs exact order slips: which table, which dish, no mistakes. The **owner** asks a different question in the evening: "What sold best today?"

The owner could read every slip again and count. That works on a quiet day. On a busy day it takes long, and the owner stands in the way of the cooks.

A database has the same problem. In an online store:

- **Customers write.** Each order is small. It must be correct: enough stock, right price, nothing half saved.
- **Dashboards read.** Each report looks at thousands of orders, joins tables and adds numbers.

One set of tables must serve both. This is hard, because they want opposite things:

| | Writing wants | Reading wants |
|---|---|---|
| Shape | Each fact stored once | Everything for one screen in one place |
| Size of work | A few rows | Many rows, added together |
| Indexes | Few, because each index makes writes slower | Many, one for each question |
| Most important | Correct | Fast |

An **index** is a sorted helper list, like the index at the back of a book. It makes finding faster, but it must be updated on every write.

Storing each fact only once is called **normalisation**. The customer name is in the `customers` table and nowhere else. This is safe, because you change it in one place. But a report must then **join** tables, which means putting the pieces back together.

## 2. The simple idea

> Use one model to change data safely.
> Use another model, shaped for the questions, to read data fast.
> When something changes on the write side, update the read side a moment later.

This is **CQRS: Command Query Responsibility Segregation**. "Segregation" just means keeping apart.

- A **command** asks to change something: "place this order". It can be refused. It returns very little.
- A **query** asks a question: "what are the top products?". It never changes anything.
- A **model** here means the shape of the data and the code around it.

In the restaurant: the slips stay in the kitchen, and someone keeps a small scoreboard for the owner. The owner only looks at the scoreboard.

## 3. How it works, step by step

Some words first:

- An **event** is a note about something that already happened, like `OrderPlaced`.
- The **outbox** is a table in the write database where events wait.
- A **transaction** is a group of changes. All are saved, or none.
- A **projection** is the code that turns events into a ready-made view. The worker that runs it is the **projector**.
- The **read model** is all the ready-made views together.

```mermaid
sequenceDiagram
  actor U as Customer
  participant C as Command API
  participant W as Write DB
  participant P as Projector
  participant R as Read DB
  participant Q as Query API
  actor D as Dashboard

  U->>C: Place order
  C->>W: BEGIN: check rules, save order, lower stock
  C->>W: save event in the outbox, COMMIT
  C-->>U: Order saved (event 42)
  Note over W,R: From here the read side is behind for a short time
  P->>W: Any new events after my bookmark?
  W-->>P: Event 42
  P->>R: BEGIN: mark 42 as processed, update views, move bookmark, COMMIT
  D->>Q: Sales per hour?
  Q->>R: Read ready-made rows
  R-->>Q: Rows
  Q-->>D: Chart data
```

1. The command API checks the rules and saves the order.
2. In the **same transaction** it saves an event in the outbox. So an order without an event is impossible.
3. The customer gets an answer. They do not wait for the read side.
4. The projector asks for new events and updates the views.
5. The dashboard reads the views. No joins, and almost no adding.

The outbox solves a real problem. If we saved the order and then sent a message to another system, a crash between the two steps would lose the message. The read side would be wrong forever.

## 4. How our code does it

**The write side checks rules and saves everything together.** `backend/src/command/place-order.ts`:

```ts
UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2 RETURNING name, category, price_cents
```

Checking and lowering the stock is one statement. Two buyers cannot both take the last item. Then, in the same transaction, `backend/src/command/outbox.ts` adds the event:

```ts
"INSERT INTO outbox (type, payload) VALUES ($1, $2) RETURNING id"
```

**The read side is denormalised.** Denormalisation means copying and pre-adding data on purpose, so a question needs only one table. `backend/sql/read-schema.sql`:

```sql
CREATE TABLE product_sales (
  product_id    BIGINT PRIMARY KEY,
  name          TEXT   NOT NULL,
  category      TEXT   NOT NULL,
  units         BIGINT NOT NULL,
  revenue_cents BIGINT NOT NULL
);
```

The product name is a copy. The totals are ready. The price of this: if a name changes, someone must update the copy too.

**The projection adds and subtracts.** `backend/src/projector/apply-events.ts`:

```ts
const sign = type === "OrderPlaced" ? 1 : -1;
...
hour.orders += sign;
hour.cancelled += cancelled;
hour.revenue += sign * order.totalCents;
```

A cancelled order is the same order with a minus sign. We use the hour when the order was **placed**, so the cancel corrects the right bar in the chart. The cancel event carries the full order, so the projector never has to ask the write side.

**The projection is idempotent.** Idempotent means: doing it twice gives the same result as doing it once. This matters because `+ 50` is not safe to repeat. So each event id can be stored only once:

```ts
INSERT INTO processed_events (event_id) SELECT unnest($1::bigint[])
ON CONFLICT DO NOTHING RETURNING event_id
```

Only ids that were really inserted are applied. The mark, the views and the **bookmark** (how far we have read) are saved in one transaction.

**The order of reading needs care.** `backend/src/projector/outbox-reader.ts` does not use "id greater than the last id". Ids are given out before a transaction is finished. Event 11 can become visible before event 10. A simple reader would jump over 10 and lose it. So we read only transactions that are older than every transaction still open:

```sql
AND tx_id < pg_snapshot_xmin(pg_current_snapshot())
```

**The query side is boring, and that is the goal.** `backend/src/query/read-reports.ts`:

```sql
SELECT product_id AS "productId", name, category, units, revenue_cents AS "revenueCents"
FROM product_sales WHERE units > 0 ORDER BY revenue_cents DESC, product_id LIMIT ...
```

The same report on the write tables is in `backend/src/command/direct-reports.ts`. It joins three tables and adds up every order item, every time.

## 5. What happens when things fail

**Eventual consistency** means: the read side is not always up to date, but if new changes stop, it will reach the same state as the write side. Reading old data in the meantime is a **stale read**. The delay is the **projection lag**.

| What fails | What happens | Why |
|---|---|---|
| Projector paused or dead | Orders still work. Charts become stale. Lag grows | The command API never talks to the projector |
| Projector comes back | It continues from the bookmark | Events waited safely in the outbox |
| Crash in the middle of a batch | Nothing is lost or counted twice | Views and bookmark are one transaction, so the batch is undone and runs again |
| The same event arrives twice | It is skipped | `processed_events` |
| Read database is down or deleted | Orders still work. No charts | The write side is the source of truth |
| Write database is down | No new orders. Charts still show old data | The query API only needs the read database |

### Read your own writes

You place an order, open "my orders", and it is not there. This feels like a bug. Showing users at least their own changes is called **read your own writes**. Ways to do it:

1. **Wait for your event (we do this).** The command returns an event id. The query sends it back: `GET /customers/1?afterEvent=42`. The query API waits until the read side has event 42, but only for a limited time. If time is up, it returns old data and marks it as stale.
2. **Use the answer of the command.** The screen already knows the new order. Show it at once, without a query.
3. **Read this one screen from the write side.** Good for small and important reads, such as the order you just paid for.
4. **Be honest.** Show "data as of 10:42". For a sales dashboard this is often enough.

### Rebuilding a projection

The read model can always be calculated again. So you can delete it. This is useful after a bug in the projection, or when you want a new view.

In our demo, delete empties the views and moves the bookmark to zero. The projector then reads all events again.

To do this without empty charts, build a second copy next to the old one, wait until it has caught up, then switch the queries to it.

### CQRS does not need event sourcing

**Event sourcing** means the events are the source of truth. There is no `orders` table with the current status. You calculate the status by reading the events.

We do **not** do that. Our truth is in the normal `orders` table. The events only tell the read side what changed. We keep old events to make the rebuild simple. We could also delete them and rebuild from the `orders` and `order_items` tables with `INSERT ... SELECT`.

You can use CQRS without event sourcing. Even two databases are not required: CQRS can be two sets of code and a few extra tables in one database.

## 6. Many servers and many users

**Reads and writes grow separately.** Most stores have many more reads than writes. With CQRS you can add ten query API servers and more copies of the read database, and leave the write side alone. A heavy report no longer slows down the checkout.

- **Query side:** easy to grow. Add servers, read copies (**replicas**) or a cache.
- **Command side:** the API is easy to copy. The database is harder, because one place must decide who gets the last item. Later you can split it, for example by region. This is called **sharding**.
- **Projector:** often the next limit. Our version works one batch at a time. To go faster, split the events into groups (**partitions**), with one worker for each group. Two workers must not fight over the same total, so either choose the groups by the key of the view, or give each worker its own part of the total and add the parts when reading.
- **Transport:** with many read models, a **message broker** such as Kafka is common. A tool like Debezium can read the database log and send the outbox rows to it. Brokers can deliver a message twice, so idempotency is still needed.
- **Different read stores:** each question can have the best tool. Search in Elasticsearch, reports in ClickHouse, simple lookups in Redis.
- **Watch the lag.** Set an alert on seconds behind. A dead projector gives no error to users. The charts only stop moving.

## 7. When to use it

**Use it when** reads and writes really want different shapes, when reports slow down your orders, when you have many more reads than writes, or when several screens need the same data in different forms.

**Do not use it when** the app is simple create, read, update, delete. Or when an index fixes the slow query. Or when users must always see the newest data. Or when a small team has no time to run one more moving part. In these cases CQRS is overkill.

Try the simple things first:

| Option | How it works | Good | Bad |
|---|---|---|---|
| One model + good indexes | Ask the write tables | Simple, always fresh | Big sums stay slow and use the same database |
| Read replica | A full copy of the write database for reading | Easy, takes reads away from the main database | Same shape, so the same slow joins. Can lag too |
| Materialized view | The database stores a query result | No extra service | In PostgreSQL, a refresh calculates everything again. Old between refreshes |
| Cache | Keep the last answers in memory for some time | Fast, easy to add | Hard to know when to throw an answer away. First request is slow |
| Data warehouse | Copy data to a system for analysis | Great for large, free questions | Often minutes or hours old. One more system |
| **CQRS with projections** | Events update ready-made views | Very fast reads, any shape, grows separately | More code, stale reads, must handle duplicates and rebuilds |

## 8. Common mistakes and wrong beliefs

- **"CQRS means two databases."** No. It means two models. Two databases are a choice.
- **"CQRS needs event sourcing or Kafka."** No. This project uses neither.
- **"CQRS makes everything faster."** No. It makes reads fast by doing the work earlier. Each write now causes extra work.
- **"Use it for the whole system."** No. Use it for the part that needs it.
- **Saving the order and sending the event in two separate steps.** One day a crash happens between them. Use an outbox.
- **Forgetting duplicates.** Then one repeated event makes the revenue wrong, and nobody notices.
- **Forgetting cancels, refunds and corrections.** Then the views only grow.
- **Using stale views for decisions.** "Is there stock left?" must be checked on the write side.
- **Not measuring the lag.** You will hear about a dead projector from an angry user.
- **An unfair comparison.** Give the write side good indexes before you say CQRS is faster.

## 9. Interview questions

**1. What is CQRS?**
Using one model to change data and a different one to read it. The write model protects the rules. The read model is shaped for the questions.

**2. Does CQRS need event sourcing?**
No. Event sourcing stores events as the truth. In CQRS the truth can be normal tables, as in my project. They work well together, but each works alone.

**3. How do you keep the two sides in sync?**
I save an event in an outbox table in the same transaction as the order. A projector reads the outbox and updates the read model. So an event cannot be lost.

**4. What if the projector gets the same event twice?**
Each event id is stored in a table with a primary key, in the same transaction as the view update. If the id is already there, the event is skipped.

**5. A user places an order but does not see it. What do you do?**
That is a stale read. The command returns an event id, and the query waits a short time for that event. Or I show the result of the command directly, or read that one screen from the write side.

**6. The projector is down for one hour. What happens?**
Orders still work. Charts are one hour old. Events wait in the outbox. When it starts again, it continues from its bookmark. An alert on the lag should tell me within minutes.

**7. There was a bug in a projection. How do you fix the data?**
Fix the code, then rebuild the view from the events or the write tables. In production I build a new version next to the old one and switch when it has caught up.

**8. When would you not use CQRS?**
For simple apps, or when an index, a replica or a materialized view is enough. CQRS adds code, delay and one more thing to watch.

## 10. Ten lines to read before recording

1. Writing wants correct data. Reading wants ready answers.
2. CQRS uses one model for commands and another for queries.
3. A command changes data and can be refused. A query only reads.
4. The order and its event are saved in one transaction: the outbox.
5. The projector turns events into ready-made views.
6. The read side is a little behind. This is eventual consistency, and the delay is the lag.
7. If the projector stops, orders still work and the charts become stale.
8. Each event counts once, even if it arrives twice. A cancel is a minus.
9. The read model can be deleted and rebuilt, because the write side is the truth.
10. CQRS does not need event sourcing. And for a simple app it is too much.
