# Decisions

Why this project is built the way it is. The `Chosen:` line records what the
code does and where; the paragraphs below explain the reasoning and what I
would change if the assumptions no longer held.

## Money type

Chosen: `amount` is `BIGINT` in minor units (cents), returned as a `Float` in
major units (`prisma/schema.prisma`, `src/wallet/wallet.logic.ts`).

Money is never stored or summed as a binary floating point number.
`DOUBLE PRECISION` cannot represent 0.10 exactly, so repeated arithmetic
drifts: 0.1 + 0.2 gives 0.30000000000000004, and equality checks on balances
become unreliable. `NUMERIC(18, 2)` would also be exact, but Prisma maps it to
`Decimal` objects that have to be converted and compared carefully at every
boundary. Integer cents keep `SUM`, comparisons and `GROUP BY` exact and let
Postgres aggregate with plain `BIGINT` arithmetic. The conversion lives in one
place: `amountToCents` rejects anything that is not a positive amount with at
most two decimals and `centsToAmount` converts back for GraphQL.

With the template's `Float` column the January income for Alice would show
floating point artifacts around the 0.10 / 0.20 credits from 2026-01-02
(0.30000000000000004 instead of 0.30) and balances would be compared with an
epsilon. The trade-off of integer cents is that zero-decimal currencies still
use the same scale and a three-decimal currency (KWD) would need a per-currency
exponent; I would add that to the account model rather than switch the storage
type.

## Primary keys and seed data

Chosen: `SERIAL` integer ids; the seed migration advances every sequence with
`setval` after inserting explicit ids
(`prisma/migrations/20261215101600_seed/migration.sql`).

The seed rows use explicit ids (users 1-10, accounts 101-1001, transactions
1-70). A Postgres sequence only moves when a default value is generated, so
after the seed `users_id_seq.last_value` was still 1. The first real insert
would ask for id 1 and fail with a duplicate key. The seed migration calls
`setval(pg_get_serial_sequence('"users"', 'id'), (SELECT MAX(id) FROM "users"))`
for all three tables, so the next `nextval` returns max + 1. I kept integer
`SERIAL` ids because the schema and the seed already model internal numeric
ids and nothing outside the API exposes them; UUIDs would help if rows were
created in several databases, which is not the case here.

## Balance and available

Chosen: `balance` is the sum of `COMPLETED` transactions (credits minus
debits); `available` is `balance` minus open outgoing holds, where an open hold
is a `HELD` transaction with no child (`src/wallet/wallet.repository.ts`,
`src/wallet/wallet.logic.ts`).

- `COMPLETED` rows are the ledger. `FAILED` rows never moved money and are
  ignored by both numbers.
- A `HELD` row is an authorization. If it has a child it was already resolved:
  a `COMPLETED` child settled the movement and is in the ledger itself, so
  counting the hold as well would subtract the amount twice; a `FAILED` child
  released the hold. Only a `HELD` row without children still reserves money.
- A hold reserves funds on the source account only. An incoming `HELD` row
  (tx 27, 1000.00 to account 101) is neither in `balance` nor in `available`
  until it completes.

Example from the seed: Alice's account 101 (USD) has `balance` 5723.68. It
has four `HELD` outgoing rows: tx 4 and tx 23 have `COMPLETED` children (5 and
24), tx 25 has a `FAILED` child (26), and only tx 22 (300.00) is open. So
`available = 5723.68 - 300.00 = 5423.68`, which is what the README output
shows. Account 102 shows 501.23 / 301.23 because tx 32 holds 200.00; Bob's
account 203 shows 150.00 / 116.67 because tx 56 holds 33.33 and tx 57 failed.

## Monthly stats

Chosen: `COMPLETED` transactions grouped by month in UTC, excluding transfers
between accounts of the same user; `User.monthlyStats` covers the user's
primary (lowest-id) account currency (`src/wallet/wallet.repository.ts`).

- Months are cut in UTC so the result does not depend on the container or
  server timezone. The seed has rows right on the boundary: tx 11 is
  `2026-01-31 23:30:00-05`, which is 2026-02-01 04:30 UTC and lands in
  February; tx 58 is `2025-12-31 23:00:00-02`, which is 2026-01-01 01:00 UTC
  and lands in January. tx 10 at 23:59:59.999 UTC stays in January.
- Income is the sum of completed credits to the user's accounts, expense the
  sum of completed debits. A completed refund (tx 9, 13, 21 back to account
  101) is an ordinary credit and counts as income; a failed chargeback (tx 26,
  63) is ignored. `HELD` rows are not counted until they complete.
- Own-account transfers (both sides belong to the same `user_id`, e.g. tx 6
  and 31 between Alice's 101 and 102) are excluded from both income and
  expense. Moving money between your own accounts is not earning or spending
  and would inflate both columns.
- Different currencies cannot be summed. The requested GraphQL shape has no
  currency argument, so `User.monthlyStats` takes the currency of the user's
  first account and aggregates all accounts of that user in that currency —
  USD for Alice, Bob and Charlie. In a real API I would expose
  `monthlyStats(currency: String)` or stats per account; adding USD and EUR
  would be a wrong number even though it is a number.

So for Alice 2026-01 comes out as income 2550.40, expense 265.66, count 7,
and 2026-02 as income 226.77, expense 1212.33, count 10; the customer refunds
are inside income and the failed and held rows are not.

## Mutations and concurrency

Chosen: each mutation runs in one PostgreSQL transaction, locks the affected
account rows with `SELECT ... FOR UPDATE` ordered by account id, re-reads
available funds under the lock, inserts the transaction and stores the
idempotency key (`src/wallet/wallet.service.ts`,
`src/wallet/wallet.repository.ts`).

The two replicas share only the database, so the lock has to be in the
database. A per-account promise chain in process memory protects nothing when
the next request lands on the other replica, and the template's nginx config
does not pin a client to one replica anyway (I did not add sticky sessions,
because correctness should not depend on routing). `SELECT ... FOR UPDATE` on
the account row serializes withdrawals and transfers for that account across
processes. The balance check and the insert happen while the lock is held, so
two concurrent withdrawals of 60.00 from an account with 100.00 cannot both
succeed. Transfers lock both accounts in ascending id order, so A→B and B→A
transfers request locks in the same order and cannot deadlock.

The lock is taken before the idempotency lookup, so retries with the same key
also serialize: the second request waits, finds the stored row and returns the
original result instead of debiting twice. The unique index on
`idempotency_key` is the safety net for one key used concurrently on different
accounts (that returns `CONFLICT`). I checked the behaviour through nginx, not
just unit tests: 10 parallel withdrawals of 30.00 from an account with 100.00
gave exactly 3 successes and 7 `Insufficient funds`; 5 parallel top-ups with
one key produced one credit and the same resulting balance; 15 parallel
transfers in opposite directions finished without deadlocks and conserved the
total.

I did not use `SERIALIZABLE` transactions: it needs retry logic on every
serialization failure and gives the same guarantee for this workload. I also
did not add an in-memory balance cache; see the template conventions below.

## Nested data in GraphQL

Chosen: `user` and its accounts load with one Prisma `select` (two SQL
queries), balances with one grouped aggregate, while `transactions` and
`monthlyStats` are field resolvers — a per-request DataLoader and one
aggregate query respectively (`src/wallet/wallet.repository.ts`,
`src/wallet/wallet.loaders.ts`, `src/wallet/account.resolver.ts`,
`src/wallet/user.resolver.ts`).

- `Query.user` selects the user and its accounts; Prisma runs one query for
  `users` and one for `accounts`. Then one raw query computes `balance` and
  open holds for all account ids at once. That is 3 SQL statements before
  field resolvers run.
- `Account.transactions` is a `@ResolveField` backed by a DataLoader created
  per request. Selected for N accounts it runs one query
  (`WHERE account_from IN (...) OR account_to IN (...)`); not selected, it
  runs nothing.
- `User.monthlyStats` is a `@ResolveField` and runs one aggregate query only
  when it is requested.

For the README query (with transactions and monthlyStats) that is 5 queries:
users, accounts, balances, transactions, monthly stats. The same query
without `transactions` and `monthlyStats` executes 3; without `transactions`
but with stats, 4. I chose this over loading the whole aggregate with a
Prisma `include` because a client that only needs balances should not pull the
full history, and a DataLoader avoids the N+1 that plain field resolvers would
create. The cost is two extra round trips on the full query, which does not
matter at this data size.

## Database initialization

Chosen: a one-shot `migrate` service runs `npx prisma migrate deploy` (schema
and seed migrations) after the database is healthy and exits; `app-1` and
`app-2` wait for `condition: service_completed_successfully`
(`docker-compose.yml`, Dockerfile target `migrate`).

Running `prisma migrate deploy` from every replica at startup is a race:
Prisma takes no cluster-wide migration lock, and two containers that start
together can both see an unapplied migration and try to create the same
tables. A separate container that has to finish before either replica starts
removes the race and makes the run-once property explicit in compose. The
migrate image keeps the Prisma CLI and `prisma/`; the runtime image does not.
In Kubernetes the same role would be a Job or a Helm hook before the
Deployment. For the same reason the Makefile no longer passes
`--abort-on-container-exit`: the migrate container exiting 0 would stop the
whole stack.

## Dockerfile

Chosen: multi-stage build with `deps`, `build`, `migrate` and `runtime`
targets; runtime is `node:24-alpine`, production dependencies only, non-root
user (`Dockerfile`).

- `deps` runs `npm ci --ignore-scripts`; the postinstall `prisma generate`
  needs `prisma/schema.prisma`, which is copied in the build stage.
- `build` copies the source, generates the Prisma client and runs
  `nest build`. Only `dist/` goes into the runtime image.
- `runtime` runs `npm ci --omit=dev --ignore-scripts --legacy-peer-deps`. The
  last flag matters: `@prisma/client` declares the Prisma CLI and TypeScript
  as peer dependencies and npm auto-installs both, dragging Prisma Studio and
  React into the image (518 MB). With `--legacy-peer-deps` the image is
  287 MB, of which about 150 MB is the Node base image. It contains no
  sources, tests or shell tooling; `USER node` keeps it non-root.
- `migrate` reuses the `deps` node_modules and adds the Prisma CLI plus
  `prisma/`; it shares layers with the other targets so app changes do not
  invalidate it.

Startup from container start to "Server listening" is about one second
locally; the rest of the container start time is Docker's own overhead.

## Template conventions

Chosen: kept the commit style (imperative subject plus `Changelog:` trailer),
tests under `tests/` mirroring `src`, English docs and strict TypeScript
without `any`; removed the agent scaffolding (`.claude/`, `CLAUDE.md`,
`AGENTS.md`, `.DS_Store`); rejected the rules that contradicted the
multi-replica requirement (see below).

Kept:

- Commit subjects in imperative mood, one logical change per commit, and the
  `Changelog: added|changed|fixed|removed|none` trailer — visible in `git log`.
- Jest specs in `tests/` mirroring `src/`, configured under `jest` in
  `package.json`.
- TypeScript type checking and ESLint with the project's rules; tests are
  linted too.

Removed:

- `.claude/skills`, `CLAUDE.md` and `AGENTS.md` are editor/agent scaffolding,
  not part of the service. `.DS_Store` was stray as well.

Rejected, with the reason:

- **Monorepo of microservices with CQRS**: `wallet-gateway` talking over TCP
  to separate ledger and stats services is a lot of contracts, failure modes
  and boilerplate for three operations on one database. A single Nest module
  with `WalletService`/`WalletRepository` is enough; the seam is already in
  the repository if the ledger ever needs its own service.
- **In-process per-account lock and "nginx keeps a client on the same
  replica"**: the nginx config round-robins and has no sticky sessions, and
  even with them other clients hit both replicas. Replaced by database row
  locks.
- **In-memory balance cache with a 30 s TTL**: a mutation invalidates the
  entry only on the replica that served it; the other replica returns stale
  money. Removed — balances are one indexed aggregate query and no cache.
- **Plain `number` doubles for money**: replaced by integer cents.
- **Single-stage image with `make` installed and migrations on every start**:
  replaced by a multi-stage image, no `make` in the image and the one-shot
  migrate service.
- **Committing the generated Prisma client**: `src/generated` stays in
  `.gitignore`; the client is generated in the build stage (and locally by
  the postinstall script). Committing it turns every schema tweak into a
  large generated diff and hides Prisma version skew between machines.
- **`numberScalarMode: 'integer'`**: balances are fractional, so amount
  fields are declared explicitly as `Float` (and the status enum with
  `registerEnumType`).
- **Port 3917 and a 17-second prime healthcheck interval**: 3000 matches the
  template's nginx/compose and needs no explanation; a prime interval has no
  effect on anything. Healthchecks use 10 s.
- **"Never edit an applied migration"**: I replaced the template's two
  migrations, but they had never been applied to a real database — this is
  the first migration the repository has. From now on changes get new
  migrations.

## What I delegated

Chosen: I chose and wrote the schema, the balance rules, the locking design
and the documentation myself; tools did mechanical work, and I checked their
output by hand.

I worked out the money representation, the definition of balance and
available, month bucketing, the locking order and the compose layout. The
Prisma CLI generated the client and applied migrations to a scratch Postgres;
ESLint and Prettier did formatting and flagged issues, and I fixed the
remaining type and logic errors by hand. Docker Compose ran the two-replica
stack, and a throwaway Node script fired parallel requests through nginx to
check locking and idempotency. I verified the README numbers twice: by
running the query over HTTP and by summing the seed ledger directly in SQL,
and by comparing Alice's and Bob's balance/available figures against the
hold rules above.
