import { Router } from "express";
import verifyInternalCall from "../../middlewares/verifyInternalCall.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { InternalController } from "./internal.controller.js";
import { InternalValidation } from "./internal.validation.js";

/**
 * Internal surface: mounted under /api/v1/internal. Signature is verified
 * BEFORE Zod parsing (the HMAC covers the raw parsed body as sent).
 * The signed path is the full request path, e.g.
 * `POST:/api/v1/internal/products/batch:<ts>:<body>`.
 */
const router: Router = Router();

router.post(
  "/internal/products/batch",
  verifyInternalCall,
  validateRequest(InternalValidation.batchProductsSchema),
  InternalController.batchProducts,
);

export const InternalRoutes = router;
