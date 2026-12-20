import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { InventoryController } from "./inventory.controller.js";
import { InventoryValidation } from "./inventory.validation.js";

const router: Router = Router();
const sellerOnly = [authenticate, requireRole("SELLER")] as const;

router.get(
  "/sellers/inventory",
  ...sellerOnly,
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "list-inventory",
    perUser: true,
  }),
  validateRequest(InventoryValidation.listQuerySchema),
  InventoryController.listSellerInventory,
);

router.get(
  "/sellers/inventory/:productId",
  ...sellerOnly,
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "get-inventory-item",
    perUser: true,
  }),
  validateRequest(InventoryValidation.productParamsSchema),
  InventoryController.getSellerInventoryItem,
);

router.put(
  "/sellers/inventory/:productId",
  ...sellerOnly,
  rateLimiter({
    maxRequests: 60,
    windowSeconds: 60,
    route: "set-inventory",
    perUser: true,
  }),
  validateRequest(InventoryValidation.updateStockSchema),
  InventoryController.setSellerStock,
);

export const InventoryRoutes = router;
