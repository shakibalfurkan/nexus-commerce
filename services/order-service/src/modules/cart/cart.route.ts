import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { CartController } from "./cart.controller.js";
import { CartValidation } from "./cart.validation.js";

const router: Router = Router();
const customerOnly = [authenticate, requireRole("CUSTOMER")] as const;

router.get(
  "/cart",
  ...customerOnly,
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "get-cart",
    perUser: true,
  }),
  CartController.getCart,
);

router.post(
  "/cart/items",
  ...customerOnly,
  rateLimiter({
    maxRequests: 60,
    windowSeconds: 60,
    route: "add-cart-item",
    perUser: true,
  }),
  validateRequest(CartValidation.addCartItemSchema),
  CartController.addItem,
);

router.patch(
  "/cart/items/:productId",
  ...customerOnly,
  rateLimiter({
    maxRequests: 60,
    windowSeconds: 60,
    route: "update-cart-item",
    perUser: true,
  }),
  validateRequest(CartValidation.updateCartItemSchema),
  CartController.updateItem,
);

router.delete(
  "/cart/items/:productId",
  ...customerOnly,
  rateLimiter({
    maxRequests: 60,
    windowSeconds: 60,
    route: "remove-cart-item",
    perUser: true,
  }),
  validateRequest(CartValidation.cartItemParamsSchema),
  CartController.removeItem,
);

router.delete(
  "/cart",
  ...customerOnly,
  rateLimiter({
    maxRequests: 20,
    windowSeconds: 60,
    route: "clear-cart",
    perUser: true,
  }),
  CartController.clearCart,
);

export const CartRoutes = router;
