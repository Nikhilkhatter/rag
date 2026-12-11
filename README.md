# Consumer Discovery & Importer (`rag`)

Utilities for discovering, fetching, filtering, and persisting municipal water/sewer consumer records for **MC Faridabad** from the Haryana Urban Local Bodies (ULB) portal into PostgreSQL, formatted with a `content` text block for downstream RAG/embedding workflows.

---

## Architecture & Files

| File | Responsibility |
| --- | --- |
| [`consumerClient.js`](./consumerClient.js) | Shared ULB portal client (`fetchConsumer`), `TARGET_MUNICIPALITY` matching (`isTargetConsumer`), `sleep`, `normalize`, and CLI `parseIdRange` helper. |
| [`consumerDiscovery.js`](./consumerDiscovery.js) | CLI tool that samples large ID ranges at fixed intervals to locate candidate ID ranges belonging to `MC Faridabad`. |
| [`consumerImporter.js`](./consumerImporter.js) | CLI tool that exhaustively fetches consumer records for a targeted ID range (up to 5,000 IDs per run) with bounded concurrency and saves matches to PostgreSQL. |
| [`consumerRepository.js`](./consumerRepository.js) | PostgreSQL repository module exporting `saveConsumer(consumer)` to upsert consumer records and build the `content` field for future embeddings. |
| [`db.js`](./db.js) | Shared `pg.Pool` setup reading `DATABASE_URL` via `dotenv/config`. |

---

## Prerequisites & Setup

- **Node.js**: ESM-enabled Node.js (`"type": "module"` in `package.json`) with built-in `fetch`, `FormData`, `AbortSignal.timeout`, and `Headers.prototype.getSetCookie()` (Node 18+ / 20+ recommended).
- **Dependencies** (from `package.json`):
  - `pg` (`^8.23.1`)
  - `dotenv` (`^18.0.10`)
- **Environment variables** (`.env`):
  - `DATABASE_URL`: PostgreSQL connection string used by `db.js`.

### Expected PostgreSQL Schema

Based on the `INSERT ... ON CONFLICT` statement in [`consumerRepository.js`](./consumerRepository.js), the database must contain a `consumers` table with at least the following columns and unique constraint:

```sql
CREATE TABLE consumers (
    consumer_id TEXT PRIMARY KEY, -- or UNIQUE constraint for ON CONFLICT (consumer_id)
    name        TEXT NOT NULL,
    address     TEXT NOT NULL,
    locality    TEXT NOT NULL,
    municipality TEXT NOT NULL,
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
```

---

## Usage

### 1. Discover Candidate ID Ranges (`consumerDiscovery.js`)

Samples every `20`th consumer ID across blocks of `1000` IDs to find ranges matching `MC Faridabad` without scanning every ID sequentially.

```bash
node consumerDiscovery.js <startId> <endId>
```

**Example:**

```bash
node consumerDiscovery.js 100000 110000
```

**Shared constants in [`consumerClient.js`](./consumerClient.js) & script constants in `consumerDiscovery.js`:**

- `PORTAL_URL` (`consumerClient.js`): `https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment`
- `TARGET_MUNICIPALITY` (`consumerClient.js`): `"MC Faridabad"`
- `BLOCK_SIZE`: `1000`
- `SAMPLE_INTERVAL`: `20`
- `REQUEST_DELAY_MS`: `300`

**How it works:**
1. Validates `startId` and `endId` as positive safe integers (`endId >= startId`).
2. Iterates through blocks of `1000` IDs, querying every `20`th ID (`fetchConsumer(consumerId)` with a 30-second timeout).
3. Matches records where `municipality` equals `"MC Faridabad"` (trimmed, case-insensitive).
4. Groups consecutive matching samples (`diff === 20`) within each block and prints expanded candidate verification ranges (`[sampleStart - 20, sampleEnd + 20]`, clamped to the block).
5. Prints a locality sample breakdown and overall discovery summary.

---

### 2. Import Consumers (`consumerImporter.js`)

Fetches every ID in a confirmed range using batched concurrent workers and upserts `MC Faridabad` records into PostgreSQL.

```bash
node consumerImporter.js <startId> <endId>
```

**Example:**

```bash
node consumerImporter.js 101000 102000
```

**Configuration constants in `consumerImporter.js`** (with `PORTAL_URL` and `TARGET_MUNICIPALITY` shared from [`consumerClient.js`](./consumerClient.js)):

- `BATCH_SIZE`: `20`
- `CONCURRENCY`: `3`
- `REQUEST_DELAY_MS`: `500` (per-worker delay after each ID)
- `BATCH_DELAY_MS`: `1500` (delay between batches)
- `MAX_IDS_PER_RUN`: `5000` (hard safety cap per execution)

**How it works:**
1. Validates `startId` and `endId` as positive safe integers and enforces `endId - startId + 1 <= 5000`.
2. Splits the range into batches of `20` IDs.
3. Runs up to `3` concurrent workers per batch (`processWithConcurrency`), sleeping `500` ms after each request.
4. For each ID:
   - Fetches the record via `GET` (session cookie) + `POST` (`PaymentType=2`, `TransID=<consumerId>`).
   - Skips missing IDs (`notFound`) and non-Faridabad municipalities (`skippedMunicipality`).
   - Calls `saveConsumer(consumer)` for matches and logs `Saved: <consumer_id> | <locality>`.
5. Prints an import summary (`checked`, `found`, `matched`, `saved`, `skippedMunicipality`, `notFound`, `errors`) and a locality breakdown.

---

### 3. Repository Layer (`consumerRepository.js`)

Exports `saveConsumer(consumer)`:

- Builds a normalized text representation stored in `content`:
  ```text
  Consumer ID: <consumerId>
  Name: <name>
  Address: <address>
  Locality: <locality>
  Municipality: <municipality>
  ```
- Executes an idempotent upsert (`ON CONFLICT (consumer_id) DO UPDATE`) updating `name`, `address`, `locality`, `municipality`, `content`, and `updated_at = CURRENT_TIMESTAMP`, returning the saved row.

---

## Test Commands

Run these from the `rag` directory (`npm test` is not configured in `package.json`).

### 1. Syntax Verification

Verify JavaScript syntax and ES module imports across all files:

```bash
node --check consumerClient.js
node --check consumerDiscovery.js
node --check consumerImporter.js
node --check consumerRepository.js
```

### 2. Database Connection Test

Checks `DATABASE_URL` in `.env` and prints the connected database name via [`tests/test.db.js`](./tests/test.db.js):

```bash
node tests/test.db.js
```

### 3. Portal Fetch Smoke Test (No DB Writes)

Runs [`api.test.js`](./api.test.js) (fetches consumer ID `141320` and prints parsed details; `saveConsumer` is commented out):

```bash
npm start
# or
node api.test.js
```

### 4. CLI Validation & Read-Only Discovery Checks

Verify `parseIdRange` validation and `MAX_IDS_PER_RUN` (`5000`) guards without making network or DB calls:

```bash
node consumerDiscovery.js
node consumerImporter.js 1 5001
```

Optional small read-only discovery sample (queries the portal for a narrow range without writing to PostgreSQL):

```bash
node consumerDiscovery.js 141300 141340
```

> **Note:** Running `node consumerImporter.js <startId> <endId>` with valid arguments (within `5000` IDs) writes matching `MC Faridabad` records to PostgreSQL. Avoid running it if you do not want new writes to your existing database.

---

## Code Review Notes & Known Limitations

1. **Unused DB pool in `consumerDiscovery.js`**: `consumerDiscovery.js` imports `pool` from `./db.js` and calls `await pool.end()` in `finally`, even though it never executes any database queries.
2. **Fragile HTML scraping**: `fetchConsumer` in `consumerClient.js` searches for the literal substring `<td>${consumerId}</td>`, extracts `<td/th>` tags via regex, and indexes fixed column positions (`fields[1]`–`fields[5]`). Nested HTML tags, HTML entities, whitespace inside `<td>`, or portal table layout changes will silently corrupt or miss fields.
3. **Two HTTP requests per consumer ID**: Every lookup opens a fresh session via `GET` before sending the `POST`, doubling request volume. Reusing a session cookie across requests (with re-initialization on expiry) could improve throughput if supported by the server.
4. **No retries or failed-ID tracking**: Transient network/HTTP errors (`429`, `5xx`, timeouts) are counted in `stats.errors` and skipped without retries or a dead-letter log for replay.
5. **Block-boundary range splitting in `consumerDiscovery.js`**: Consecutive matching samples are grouped only within a single `1000`-ID block, so a continuous range spanning a block boundary is reported as two separate candidate ranges.
