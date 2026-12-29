-- READ SIDE: ready-made answers, one table per question on the dashboard.
-- Data is copied and pre-added on purpose (denormalised). No joins are needed.
-- Everything here can be deleted and rebuilt from the events.

CREATE TABLE sales_per_hour (
  hour          TIMESTAMPTZ PRIMARY KEY,
  orders        BIGINT NOT NULL,  -- cancelled orders are not counted here
  cancelled     BIGINT NOT NULL,
  revenue_cents BIGINT NOT NULL
);

CREATE TABLE product_sales (
  product_id    BIGINT PRIMARY KEY,
  name          TEXT   NOT NULL,
  category      TEXT   NOT NULL,
  units         BIGINT NOT NULL,
  revenue_cents BIGINT NOT NULL
);
CREATE INDEX product_sales_top ON product_sales (revenue_cents DESC, product_id);

CREATE TABLE customer_summary (
  customer_id   BIGINT PRIMARY KEY,
  name          TEXT   NOT NULL,
  city          TEXT   NOT NULL,
  orders        BIGINT NOT NULL,
  cancelled     BIGINT NOT NULL,
  spent_cents   BIGINT NOT NULL,
  last_order_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX customer_summary_top ON customer_summary (spent_cents DESC, customer_id);

-- Remembers which events were already applied. This makes the projection idempotent.
CREATE TABLE processed_events (
  event_id BIGINT PRIMARY KEY
);

-- The bookmark: how far the projector has read in the outbox. Always one row.
CREATE TABLE checkpoint (
  only_row      BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_row),
  last_tx_id    BIGINT NOT NULL DEFAULT 0,
  last_event_id BIGINT NOT NULL DEFAULT 0,
  last_event_at TIMESTAMPTZ  -- shown on the dashboard as "data as of"
);
INSERT INTO checkpoint DEFAULT VALUES;
