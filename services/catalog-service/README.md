# catalog-service

Shops, categories, products and reviews on MongoDB Atlas via Mongoose.
Public storefront reads, seller management, customer reviews, admin
moderation, and a signed internal batch endpoint for order-service.
Full contract: `docs/plans/catalog-service.md`.

## Run

```bash
cp .env.example .env   # MONGODB_URI (replica-set URI), shared JWT/HMAC secrets
pnpm db:sync-indexes   # create/update indexes (production: autoIndex is off)
pnpm dev               # port 5001
pnpm build && pnpm start
pnpm test              # vitest + mongodb-memory replSet + supertest
```

Image uploads: multer stages files in `uploads/` (service root, gitignored),
uploads them to Cloudinary, then deletes the temp file. Set
`CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET`; when unset, upload routes return
503 and JSON image-URL assignment still works.
