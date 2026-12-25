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
| `IDENTITY_SERVICE_URL`      | Identity service internal URL (required) |
| `CATALOG_SERVICE_URL`       | Catalog service internal URL (required)  |
| `ORDER_SERVICE_URL`         | Order service internal URL (required)    |
| `REDIS_DATABASE_URL`        | Redis connection string          |
| `ALLOWED_ORIGINS`           | CORS allowed origins             |
| `CIRCUIT_BREAKER_THRESHOLD` | Failure threshold for breaker    |
| `TRUST_PROXY` | Express `trust proxy` value (hop count or trusted proxy list) |
| `CLIENT_IP_HMAC_SECRET` | Shared secret for signed client-IP forwarding headers |
| `CLIENT_IP_HMAC_MAX_SKEW_MS` | Max age of a signed client-IP timestamp (default 5 min) |

Full list available in `.env.example`.

## Trusted client IP forwarding

Identity-service rate limits use `X-Forwarded-For`. The gateway never trusts
arbitrary inbound values: it resolves one canonical client IP per request and
overwrites `X-Forwarded-For` before proxying.

Trusted frontends/BFFs may sign the real browser IP with
`CLIENT_IP_HMAC_SECRET` using these headers:

- `X-Nexus-Client-IP`: IPv4 or IPv6 address
- `X-Nexus-Client-IP-Timestamp`: Unix epoch milliseconds
- `X-Nexus-Client-IP-Signature`: hex HMAC-SHA256 of
  `nexus-client-ip:v1:<ip>:<timestamp>`

Invalid, incomplete, or stale signatures are logged and ignored; the gateway
falls back to the TCP peer address and never trusts arbitrary
`X-Forwarded-For`, `X-Real-IP`, or `X-Vercel-Forwarded-For` headers. Signing
headers are stripped before the request is proxied, and downstream services
must only be reachable from the gateway.

Auth/authn responses (all identity-service responses, responses with
`Set-Cookie`, auth-cookie requests, and `Authorization` bearer requests) are
stamped `Cache-Control: no-store`.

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
exposed directly and must not be publicly reachable.

## Tests

```bash
pnpm --filter api-gateway test
```

The proxy test proves the Stripe webhook raw body and signature header pass
through unchanged while internal paths are blocked.
