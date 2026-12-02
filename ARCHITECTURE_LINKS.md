# Architecture links and adapted components

## Balart Connect

The application remains a Node.js/Express service with a static browser client and
the existing legacy routes/WebSocket endpoint. The v2 transaction domain is
isolated behind `platform-service.js` and `platform-db.js`. Production requires
`DATABASE_URL` (PostgreSQL); local development keeps the existing SQLite adapter
so the historical tests can run without external services. V2 schema changes are
versioned in `db/migrations/`.

## Adapted from AAA EMPIRE DE CODE

- `src/wallet_ledger_compiler.c` and `include/wallet_ledger_compiler.h` were
  reviewed for bounds-first validation and integer-only accounting. The fixed
  Q21.10 catalog and FNV checksum are not reused as a mutable payment ledger.
  `domain/finance.js` instead uses integer minor units with `BigInt` and checks
  each value against the safe storage range; `ledger_entries` persist movements.
- `src/sql_migration_engine.c` and its tests informed the migration ordering,
  foreign-key relationships, and preference for exact numeric storage. The
  PostgreSQL migration stores financial values as `BIGINT` minor units instead
  of floating point or a provider-specific static manifest.
- Existing tests explicitly disclose where a feature is only a generated
  manifest and not a live payment provider; the same distinction is retained:
  simulated wallet credits are gated and are not represented as a real payment.

## Adapted from EMPIRE_D_AUTOMATISATION

- `src/rate_limit.c` demonstrates bounded token accounting, but is a native
  in-process primitive. It is not imported into the Node service; distributed
  request limiting still requires a shared store.
- `src/telemetry_fabric.c` and `src/chrono_ingest.c` informed the use of
  append-only, verifiable audit records. The platform audit log hashes canonical
  event content with SHA-256 and links each record to its predecessor inside the
  same database transaction. The native in-memory FNV log is not treated as
  durable or cryptographic.
- `build_and_run.bat` and `.github/workflows/ci.yml` were reviewed as native
  build/test automation, not Render deployment scripts. Render uses the Node
  production build command in `render.yaml`; no Windows-only executable is
  brought into the deploy image.

## Operational boundaries

- `PAYMENT_MODE=sandbox` permits only explicit simulated wallet top-ups in
  non-production mode. Production simulation additionally requires
  `ENABLE_PAYMENT_SIMULATION=true`; Render defaults it off.
- Real Stripe/mobile-money processing, TURN relays, and multi-instance live
  presence require provider credentials/services. The current simulated payment
  path does not claim settlement with an external provider.
- Set `DATABASE_URL`, `JWT_SECRET`, and the optional initial admin credentials
  in Render's environment settings. Never commit those values.
