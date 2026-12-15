# Wallet service

Multi-currency wallet backend built with NestJS, Prisma, GraphQL and PostgreSQL.

## Overview

- `Query.user` returns a user with accounts, computed `balance` and `available`, ledger transactions and monthly statistics.
- Mutations `topUp`, `withdraw` and `transfer` change balances atomically. Every mutation requires an `idempotencyKey`.
- Money is stored as integer minor units (cents) and exposed in major units by the API. The reasoning behind this and the other design choices is in [DECISIONS.md](DECISIONS.md).

## Running

Docker and Docker Compose are the only requirements.

```bash
make up            # or: docker compose up --build
```

The stack starts PostgreSQL, runs the migrations and seed data in a one-shot `migrate` container, then starts two identical replicas (`app-1`, `app-2`) behind nginx.

- GraphQL endpoint: <http://localhost:3000/graphql> (open in a browser for the landing page, or POST queries with `Content-Type: application/json`)
- Health check: <http://localhost:3000/health>

```bash
make up-d          # run detached
make down          # stop and remove containers and volumes (next start re-seeds)
make logs
```

`docker compose up --build` works the same way as `make up`.

## Local development

Node 24 is required.

```bash
npm install        # also generates the Prisma client
npm run lint
npm run test
npm run build
npm start
```

`DATABASE_URL` is read from the environment or `.env` (see `.env.example`). Migrations live in `prisma/migrations` and are applied with `npx prisma migrate deploy`.

## API

### Query

```graphql
query {
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats {
      month
      income
      expense
      count
    }
  }
}
```

`name` is matched exactly; the seed contains `Alice`, `Bob` and `Charlie` (plus `alice`, `Charlotte`, `Dave`, and a few merchant/employer users). `balance` is the sum of completed transactions and `available` subtracts open holds. `monthlyStats` covers completed movements in the user's primary account currency, grouped by UTC month.

### Mutations

```graphql
mutation TopUp($accountId: Int!, $amount: Float!, $idempotencyKey: String!) {
  topUp(accountId: $accountId, amount: $amount, idempotencyKey: $idempotencyKey) {
    id
    currency
    balance
    available
  }
}

mutation Withdraw($accountId: Int!, $amount: Float!, $idempotencyKey: String!) {
  withdraw(accountId: $accountId, amount: $amount, idempotencyKey: $idempotencyKey) {
    id
    currency
    balance
    available
  }
}

mutation Transfer(
  $fromAccountId: Int!
  $toAccountId: Int!
  $amount: Float!
  $idempotencyKey: String!
) {
  transfer(
    fromAccountId: $fromAccountId
    toAccountId: $toAccountId
    amount: $amount
    idempotencyKey: $idempotencyKey
  ) {
    id
    currency
    balance
    available
  }
}
```

- `amount` is in major units with at most two decimals (for example `50.25`).
- `idempotencyKey` is required. Repeating a request with the same key and parameters returns the original result without moving money again; reusing a key with different parameters fails with `CONFLICT`.
- `transfer` requires both accounts to have the same currency.
- Errors carry a GraphQL `extensions.code`: `BAD_REQUEST` (invalid amount, insufficient funds, currency mismatch), `NOT_FOUND` (unknown account), `CONFLICT` (idempotency key clash).

Example request:

```bash
curl -s http://localhost:3000/graphql \
  -H 'Content-Type: application/json' \
  -d '{"query":"mutation { topUp(accountId: 101, amount: 25.50, idempotencyKey: \"demo-1\") { id balance available } }"}'
```

## Query results

The output below is the response for the query above, executed over HTTP through nginx (`POST http://localhost:3000/graphql`) against the stack started with `make up` on a fresh volume, for the seed users `Alice`, `Bob` and `Charlie`.

### Alice

```json
{
  "data": {
    "user": {
      "name": "Alice",
      "accounts": [
        {
          "currency": "USD",
          "balance": 5723.68,
          "available": 5423.68,
          "transactions": [
            {
              "amount": 9.97,
              "createdAt": "2026-12-01T08:00:00.000Z"
            },
            {
              "amount": 200,
              "createdAt": "2026-04-01T12:00:00.000Z"
            },
            {
              "amount": 500,
              "createdAt": "2026-03-20T12:00:00.000Z"
            },
            {
              "amount": 2500.1,
              "createdAt": "2026-03-12T09:00:00.000Z"
            },
            {
              "amount": 1000,
              "createdAt": "2026-03-10T10:00:00.000Z"
            },
            {
              "amount": 25,
              "createdAt": "2026-03-09T10:00:00.000Z"
            },
            {
              "amount": 25,
              "createdAt": "2026-03-08T10:00:00.000Z"
            },
            {
              "amount": 64.5,
              "createdAt": "2026-03-07T10:00:00.000Z"
            },
            {
              "amount": 80,
              "createdAt": "2026-03-06T10:00:00.000Z"
            },
            {
              "amount": 300,
              "createdAt": "2026-03-05T10:00:00.000Z"
            },
            {
              "amount": 100,
              "createdAt": "2026-02-28T22:00:00.000Z"
            },
            {
              "amount": 1100,
              "createdAt": "2026-02-20T12:00:00.000Z"
            },
            {
              "amount": 75.25,
              "createdAt": "2026-02-15T10:00:00.000Z"
            },
            {
              "amount": 150,
              "createdAt": "2026-02-14T10:00:00.000Z"
            },
            {
              "amount": 33.33,
              "createdAt": "2026-02-12T10:00:00.000Z"
            },
            {
              "amount": 33.33,
              "createdAt": "2026-02-11T10:00:00.000Z"
            },
            {
              "amount": 33.33,
              "createdAt": "2026-02-10T10:00:00.000Z"
            },
            {
              "amount": 49.99,
              "createdAt": "2026-02-03T11:00:00.000Z"
            },
            {
              "amount": 12.34,
              "createdAt": "2026-02-01T04:30:00.000Z"
            },
            {
              "amount": 0.3,
              "createdAt": "2026-02-01T00:00:00.000Z"
            },
            {
              "amount": 20,
              "createdAt": "2026-01-31T23:59:59.999Z"
            },
            {
              "amount": 50,
              "createdAt": "2026-01-25T11:00:00.000Z"
            },
            {
              "amount": 199.99,
              "createdAt": "2026-01-20T14:00:00.000Z"
            },
            {
              "amount": 2500.1,
              "createdAt": "2026-01-15T09:00:00.000Z"
            },
            {
              "amount": 1000,
              "createdAt": "2026-01-10T12:00:00.000Z"
            },
            {
              "amount": 45.67,
              "createdAt": "2026-01-06T03:00:00.000Z"
            },
            {
              "amount": 45.67,
              "createdAt": "2026-01-05T18:00:00.000Z"
            },
            {
              "amount": 0.2,
              "createdAt": "2026-01-02T10:05:00.000Z"
            },
            {
              "amount": 0.1,
              "createdAt": "2026-01-02T10:00:00.000Z"
            },
            {
              "amount": 2500.1,
              "createdAt": "2025-12-15T09:00:00.000Z"
            }
          ]
        },
        {
          "currency": "USD",
          "balance": 501.23,
          "available": 301.23,
          "transactions": [
            {
              "amount": 200,
              "createdAt": "2026-04-01T12:00:00.000Z"
            },
            {
              "amount": 500,
              "createdAt": "2026-03-20T12:00:00.000Z"
            },
            {
              "amount": 1.23,
              "createdAt": "2026-02-01T00:00:01.000Z"
            },
            {
              "amount": 1000,
              "createdAt": "2026-01-10T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": 972.62,
          "available": 972.62,
          "transactions": [
            {
              "amount": 500,
              "createdAt": "2026-04-02T10:00:00.000Z"
            },
            {
              "amount": 0.1,
              "createdAt": "2026-03-26T10:00:00.000Z"
            },
            {
              "amount": 0.7,
              "createdAt": "2026-03-25T10:00:00.000Z"
            },
            {
              "amount": 19.99,
              "createdAt": "2026-03-03T10:00:00.000Z"
            },
            {
              "amount": 19.99,
              "createdAt": "2026-02-24T10:00:00.000Z"
            },
            {
              "amount": 19.99,
              "createdAt": "2026-02-23T10:00:00.000Z"
            },
            {
              "amount": 19.99,
              "createdAt": "2026-02-22T10:00:00.000Z"
            },
            {
              "amount": 1012,
              "createdAt": "2026-02-20T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "GBP",
          "balance": 0,
          "available": 0,
          "transactions": []
        }
      ],
      "monthlyStats": [
        {
          "month": "2025-12",
          "income": 2500.1,
          "expense": 0,
          "count": 1
        },
        {
          "month": "2026-01",
          "income": 2550.4,
          "expense": 265.66,
          "count": 7
        },
        {
          "month": "2026-02",
          "income": 226.77,
          "expense": 1212.33,
          "count": 10
        },
        {
          "month": "2026-03",
          "income": 2500.1,
          "expense": 64.5,
          "count": 2
        },
        {
          "month": "2026-12",
          "income": 0,
          "expense": 9.97,
          "count": 1
        }
      ]
    }
  }
}
```

### Bob

```json
{
  "data": {
    "user": {
      "name": "Bob",
      "accounts": [
        {
          "currency": "USD",
          "balance": 620.57,
          "available": 560.57,
          "transactions": [
            {
              "amount": 400,
              "createdAt": "2026-04-20T10:00:00.000Z"
            },
            {
              "amount": 400,
              "createdAt": "2026-04-05T10:00:00.000Z"
            },
            {
              "amount": 10,
              "createdAt": "2026-03-19T10:00:00.000Z"
            },
            {
              "amount": 60,
              "createdAt": "2026-03-18T10:00:00.000Z"
            },
            {
              "amount": 0.1,
              "createdAt": "2026-03-17T10:00:00.000Z"
            },
            {
              "amount": 0.1,
              "createdAt": "2026-03-16T10:00:00.000Z"
            },
            {
              "amount": 0.1,
              "createdAt": "2026-03-15T10:00:00.000Z"
            },
            {
              "amount": 400,
              "createdAt": "2026-03-10T10:00:00.000Z"
            },
            {
              "amount": 88.88,
              "createdAt": "2026-03-01T07:59:59.999Z"
            },
            {
              "amount": 500,
              "createdAt": "2026-02-18T12:00:00.000Z"
            },
            {
              "amount": 75.25,
              "createdAt": "2026-02-15T10:00:00.000Z"
            },
            {
              "amount": 150,
              "createdAt": "2026-02-14T10:00:00.000Z"
            },
            {
              "amount": 125,
              "createdAt": "2026-02-02T10:00:00.000Z"
            },
            {
              "amount": 250,
              "createdAt": "2026-01-20T10:00:00.000Z"
            },
            {
              "amount": 1800,
              "createdAt": "2026-01-15T09:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": 309.4,
          "available": 309.4,
          "transactions": [
            {
              "amount": 0.1,
              "createdAt": "2026-03-26T10:00:00.000Z"
            },
            {
              "amount": 0.7,
              "createdAt": "2026-03-25T10:00:00.000Z"
            },
            {
              "amount": 50,
              "createdAt": "2026-03-01T10:00:00.000Z"
            },
            {
              "amount": 200,
              "createdAt": "2026-02-19T10:00:00.000Z"
            },
            {
              "amount": 460,
              "createdAt": "2026-02-18T12:00:00.000Z"
            }
          ]
        },
        {
          "currency": "EUR",
          "balance": 150,
          "available": 116.67,
          "transactions": [
            {
              "amount": 100,
              "createdAt": "2026-03-04T10:00:00.000Z"
            },
            {
              "amount": 33.33,
              "createdAt": "2026-03-02T10:00:00.000Z"
            },
            {
              "amount": 50,
              "createdAt": "2026-03-01T10:00:00.000Z"
            },
            {
              "amount": 200,
              "createdAt": "2026-02-19T10:00:00.000Z"
            }
          ]
        }
      ],
      "monthlyStats": [
        {
          "month": "2026-01",
          "income": 1800,
          "expense": 250,
          "count": 2
        },
        {
          "month": "2026-02",
          "income": 125,
          "expense": 575.25,
          "count": 3
        },
        {
          "month": "2026-03",
          "income": 10,
          "expense": 489.18,
          "count": 6
        },
        {
          "month": "2026-04",
          "income": 400,
          "expense": 400,
          "count": 2
        }
      ]
    }
  }
}
```

### Charlie

```json
{
  "data": {
    "user": {
      "name": "Charlie",
      "accounts": [
        {
          "currency": "USD",
          "balance": 1047.23,
          "available": 1047.23,
          "transactions": [
            {
              "amount": 5000,
              "createdAt": "2026-03-03T10:00:00.000Z"
            },
            {
              "amount": 120,
              "createdAt": "2026-03-02T10:00:00.000Z"
            },
            {
              "amount": 120,
              "createdAt": "2026-02-06T10:00:00.000Z"
            },
            {
              "amount": 120,
              "createdAt": "2026-02-05T10:00:00.000Z"
            },
            {
              "amount": 125,
              "createdAt": "2026-02-02T10:00:00.000Z"
            },
            {
              "amount": 77.77,
              "createdAt": "2026-01-22T10:00:00.000Z"
            },
            {
              "amount": 250,
              "createdAt": "2026-01-20T10:00:00.000Z"
            },
            {
              "amount": 1000,
              "createdAt": "2026-01-01T01:00:00.000Z"
            }
          ]
        },
        {
          "currency": "GBP",
          "balance": 0,
          "available": 0,
          "transactions": [
            {
              "amount": 300,
              "createdAt": "2026-03-05T10:00:00.000Z"
            },
            {
              "amount": 300,
              "createdAt": "2026-03-04T10:00:00.000Z"
            }
          ]
        }
      ],
      "monthlyStats": [
        {
          "month": "2026-01",
          "income": 1250,
          "expense": 77.77,
          "count": 3
        },
        {
          "month": "2026-02",
          "income": 0,
          "expense": 245,
          "count": 2
        },
        {
          "month": "2026-03",
          "income": 120,
          "expense": 0,
          "count": 1
        }
      ]
    }
  }
}
```
