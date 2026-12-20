# API Gateway

Single entry point for all Nexus Commerce client requests.

## Responsibilities

- Route incoming requests to appropriate microservices
- JWT validation and authentication enforcement
- Rate limiting (per-IP, per-endpoint)
- Request/response transformation
- Circuit breaker for downstream service resilience
- Request ID generation and tracing
- Security headers (Helmet)
- CORS configuration

## Tech Stack

- **Runtime:** Node.js 24, TypeScript
- **Framework:** Express 5
- **Proxy:** http-proxy-middleware
- **Cache:** Redis (rate limiting)
- **Logging:** Winston

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable                    | Description                      |
| --------------------------- | -------------------------------- |
| `IDENTITY_SERVICE_URL`      | Identity service internal URL    |
| `CATALOG_SERVICE_URL`       | Catalog service internal URL     |
| `ORDER_SERVICE_URL`         | Order service internal URL       |
| `REDIS_DATABASE_URL`        | Redis connection string          |
| `ALLOWED_ORIGINS`           | CORS allowed origins             |
| `CIRCUIT_BREAKER_THRESHOLD` | Failure threshold for breaker    |

Full list available in `.env.example`.

## Development

```bash
# From monorepo root
pnpm dev --filter=api-gateway
```

## Docker

Build using Turbo Prune (recommended):

```bash
turbo prune --scope=api-gateway --docker
cd .out && docker build -t api-gateway .
```

See root-level Docker Compose for multi-service orchestration.

## API Endpoints

| Method | Path                                   | Description                                      |
| ------ | -------------------------------------- | ------------------------------------------------ |
| All    | `/identity-service/*`                  | Proxied to identity-service                      |
| All    | `/catalog-service/*`                   | Proxied to catalog-service                       |
| All    | `/order-service/*`                     | Proxied to order-service                         |
| POST   | `/order-service/api/v1/payments/webhook` | Raw Stripe webhook forwarded unchanged         |

`/api/v1/internal/*` paths on every proxied service are blocked with `404`
before reaching the upstream. Proxies are mounted before any body parser, so
the Stripe webhook receives the exact raw bytes and `Stripe-Signature` header.
The gateway remains the only public entrypoint; downstream services are never
exposed directly.

## Tests

```bash
pnpm --filter api-gateway test
```

The proxy test proves the Stripe webhook raw body and signature header pass
through unchanged while internal paths are blocked.
