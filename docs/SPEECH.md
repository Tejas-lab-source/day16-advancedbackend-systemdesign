# Speech

Word count: 227 words

---

Your store is busy. Orders are coming in. Then your manager opens the sales dashboard, and the same database has to do both jobs.

Writing needs correct data. Reading needs fast answers.

Think of a restaurant. The kitchen keeps every order slip. The owner does not want to count slips. The owner wants a scoreboard.

This is CQRS. One model to write, another model to read.

I built it with a small online store. All the data is simulated. Each order is saved in Postgres, together with an event. A worker reads the events and updates the scoreboard. So the charts read ready answers. Here is the same report on both sides, with real measured times.

Now let's break it. I pause the worker. Orders still work, but the charts are old, and the lag is growing. I start it again, and it catches up.

Now I delete the whole read side. The orders are still safe. So I can rebuild every chart from the events. Each event counts only once, and cancelled orders are taken out.

With more users, I can add more servers just for reading. But the charts can be a little late, so watch that delay.

I learned that CQRS is not free. You get fast reads, but you must handle old data. For a small app, a good index may be enough.

---

# 30-second version

Word count: 81 words

---

One database has to save orders and also build reports. These jobs want different things.

CQRS splits them. One model to write, another model to read.

In my project, a worker copies each change to ready-made charts. When I pause the worker, orders still work, but the charts get old. I start it again, and it catches up. I can even delete the read side and rebuild it.

The price is a small delay, and you have to plan for it.
