import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { requireIdempotencyKey } from "../../middlewares/idempotencyKey.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { OrderController } from "./order.controller.js";
import { OrderValidation } from "./order.validation.js";

const router: Router = Router();

// ─── Customer surface ───

router.post(
  "/orders/checkout",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({
    maxRequests: 20,
    windowSeconds: 60,
    route: "checkout",
    perUser: true,
  }),
  requireIdempotencyKey(),
  validateRequest(OrderValidation.checkoutSchema),
  OrderController.checkout,
);

router.get(
  "/orders",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "list-orders",
    perUser: true,
  }),
  validateRequest(OrderValidation.customerListQuerySchema),
  OrderController.listOrders,
);

router.get(
  "/orders/:id",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "get-order",
    perUser: true,
  }),
  validateRequest(OrderValidation.orderIdParamsSchema),
  OrderController.getOrder,
);

router.post(
  "/orders/:id/pay",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({
    maxRequests: 30,
    windowSeconds: 60,
    route: "pay-order",
    perUser: true,
  }),
  validateRequest(OrderValidation.orderIdParamsSchema),
  OrderController.payOrder,
);

router.post(
  "/orders/:id/cancel",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({
    maxRequests: 20,
    windowSeconds: 60,
    route: "cancel-order",
    perUser: true,
  }),
  validateRequest(OrderValidation.orderIdParamsSchema),
  OrderController.cancelOrder,
);

// ─── Seller surface ───

router.get(
  "/sellers/orders",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "list-seller-orders",
    perUser: true,
  }),
  validateRequest(OrderValidation.sellerOrderListQuerySchema),
  OrderController.listSellerOrders,
);

router.get(
  "/sellers/orders/:id",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "get-seller-order",
    perUser: true,
  }),
  validateRequest(OrderValidation.sellerOrderIdParamsSchema),
  OrderController.getSellerOrder,
);

router.patch(
  "/sellers/orders/:id/status",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({
    maxRequests: 60,
    windowSeconds: 60,
    route: "update-seller-order-status",
    perUser: true,
  }),
  validateRequest(OrderValidation.sellerOrderStatusSchema),
  OrderController.updateSellerOrderStatus,
);

// ─── Admin surface ───

router.get(
  "/admins/orders",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "admin-list-orders",
    perUser: true,
  }),
  validateRequest(OrderValidation.adminListQuerySchema),
  OrderController.listAdminOrders,
);

router.get(
  "/admins/orders/:id",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  rateLimiter({
    maxRequests: 120,
    windowSeconds: 60,
    route: "admin-get-order",
    perUser: true,
  }),
  validateRequest(OrderValidation.orderIdParamsSchema),
  OrderController.getAdminOrder,
);

router.post(
  "/admins/orders/:id/refund",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  rateLimiter({
    maxRequests: 20,
    windowSeconds: 60,
    route: "admin-refund-order",
    perUser: true,
  }),
  requireIdempotencyKey(),
  validateRequest(OrderValidation.adminRefundSchema),
  OrderController.refundOrderByAdmin,
);

export const OrderRoutes = router;
