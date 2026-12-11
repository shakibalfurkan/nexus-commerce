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

| Variable                    | Description                   |
| --------------------------- | ----------------------------- |
| `IDENTITY_SERVICE_URL`      | Identity service internal URL |
| `REDIS_URL`                 | Redis connection string       |
| `ALLOWED_ORIGINS`           | CORS allowed origins          |
| `CIRCUIT_BREAKER_THRESHOLD` | Failure threshold for breaker |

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

| Method | Path                  | Description                 |
| ------ | --------------------- | --------------------------- |
| All    | `/identity-service/*` | Proxied to identity-service |

Catalog and order routes will be added when those services exist. The gateway
remains the only public entrypoint; downstream services are never exposed
directly.
