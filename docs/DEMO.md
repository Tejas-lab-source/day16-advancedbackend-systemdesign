# Recording plan

## Before recording (about 10 minutes)

1. Start Docker Desktop. Close other heavy apps.
2. Start with fresh data and wait for `Load generator ready` in the log:

   ```bash
   docker compose down -v
   ```

   ```bash
   docker compose up --build
   ```

3. Do one full practice with the table below. Look at how long the rebuild takes on your laptop. It took about 14 seconds on the test machine.
4. If you used the demo before, click **Resume projector** and **Stop customers**. The lag must be 0.
5. Open http://localhost:8080 in full screen (F11), 1920×1080, browser zoom 100%. Choose light or dark mode.
6. Click **Measure now** once and wait for the three rows. The first run is slower, so do this before recording. Look at your numbers.
7. Optional: open a second terminal with large text for the logs:

   ```bash
   docker compose logs -f --no-log-prefix --tail 5 command-api projector query-api
   ```

8. Turn off notifications. Record in 1080p.

## While recording

Times are a guide. Speak calmly and let the screen catch up.

| Time | Click or show | Speech line |
|---|---|---|
| 0:00 | Dashboard, everything green. Click **Start customers** | "Your store is busy. Orders are coming in…" |
| 0:08 | Point at the **Write side** number, then at the charts | "Writing needs correct data. Reading needs fast answers." |
| 0:12 | Stay on the dashboard | "Think of a restaurant…" |
| 0:22 | Move the mouse along the top row: write side → lag → read side | "This is CQRS. One model to write, another model to read." |
| 0:26 | Point at the "All data is simulated" label, then the arrows | "I built it with a small online store…" |
| 0:38 | Point at the table **Same report, two ways** (already measured) | "Here is the same report on both sides, with real measured times." |
| 0:43 | Click **Pause projector**. Then click **Place order** | "Now let's break it. I pause the worker…" |
| 0:48 | Point at the growing lag, the **Stale** labels, and "Still old after 2000 ms" | "Orders still work, but the charts are old, and the lag is growing." |
| 0:53 | Click **Resume projector**. The lag drops | "I start it again, and it catches up." |
| 0:57 | Click **Stop customers**, then **Delete read model**. Charts are empty | "Now I delete the whole read side. The orders are still safe." |
| 1:03 | Click **Rebuild read model**. Bars grow back | "So I can rebuild every chart from the events…" |
| 1:12 | Let the rebuild finish. Point at "Last rebuild: … events in … s" | "With more users, I can add more servers just for reading…" |
| 1:20 | Both numbers are equal again, all green | "I learned that CQRS is not free…" |
| 1:30 | Stay two seconds on the green dashboard | (end) |

If you want to say a number, read it from **your** screen. Do not use the numbers from the README.

Extra scenes if you have time:

- **A rule says no:** choose "Signed Poster (only 3!)", quantity 4, click **Place order**. You see "Not enough stock".
- **Cancel:** click **Place order**, then **Cancel that order**. The customer's order count goes back down.

## If something goes wrong

| Problem | What to do |
|---|---|
| "port is already allocated" | Copy `.env.example` to `.env`, set `WEB_PORT=8090`, start again, open http://localhost:8090 |
| "Cannot connect to the Docker daemon" | Docker Desktop is not running. Start it and wait until it is ready |
| "Creating simulated history…" stays on screen | The first start needs time. Check it with `docker compose logs loadgen` |
| "Projector offline" | `docker compose start projector`. It continues from its bookmark |
| A button does not react | Reload the page. Then check `docker compose ps`: all should be "healthy" |
| "Read side is behind" in the comparison | Customers are still running. Click **Stop customers**, wait for lag 0, measure again |
| The rebuild is too slow for the video | Cut the waiting part, or start with less data: set `SEED_ORDERS=100000` in `.env`, then `docker compose down -v` and start again. The time difference will be smaller |
| Numbers look strange | `docker compose down -v`, then `docker compose up --build` |
| You want proof that everything is correct | `docker compose run --rm demo`. It must end with `PASSED`. It deletes and rebuilds the read model, so do not run it while recording the dashboard |
