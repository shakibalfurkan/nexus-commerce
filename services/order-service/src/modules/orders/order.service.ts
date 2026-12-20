import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from "@nexus/errors";
import { z } from "zod";
import config from "../../config/index.js";
import { Prisma } from "../../generated/prisma/client.js";
import { IdentityClient } from "../../lib/identityClient.js";
import { prisma, type PrismaTransactionClient } from "../../lib/prisma.js";
import logger from "../../utils/logger.js";
import { generateOrderNumber } from "../../utils/orderNumber.js";
import { hashRequestPayload } from "../../utils/requestHash.js";
import { hashSha256Hex } from "@nexus/service-kit";
import * as IdempotencyRepository from "../../repositories/idempotency.js";
import * as InventoryRepository from "../../repositories/inventory.js";
import * as OrderItemRepository from "../../repositories/orderItem.js";
import * as OrderRepository from "../../repositories/order.js";
import type { OrderWithDetails } from "../../repositories/order.js";
import * as SellerOrderRepository from "../../repositories/sellerOrder.js";
import { CartService } from "../cart/cart.service.js";
import type { CartLineDTO } from "../cart/cart.dto.js";
import { PaymentService } from "../payments/payment.service.js";
import type {
  PaymentIntentResponseDTO,
  RefundResponseDTO,
} from "../payments/payment.dto.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import {
  writeOrderCancelled,
  writeOrderCreated,
  writeOrderFulfilled,
  writeOrderRefunded,
  writePaymentRefunded,
} from "../../events/domainEvents.js";
import {
  toAdminOrderDTO,
  toOrderDTO,
  toSellerOrderDetailDTO,
  toSellerOrderListDTO,
  type AdminOrderDTO,
  type OrderDTO,
  type SellerOrderDTOView,
} from "./order.dto.js";

export interface ServiceResponse {
  statusCode: number;
  body: unknown;
}

interface PreparedCheckoutLine {
  productId: string;
  title: string;
  slug: string;
  firstImage: string | null;
  unitPriceMinor: number;
  currency: string;
  quantity: number;
  lineTotalMinor: number;
  shopId: string;
  sellerId: string;
}

interface PreparedSellerOrder {
  sellerId: string;
  shopId: string;
  subtotalAmountMinor: number;
  items: PreparedCheckoutLine[];
}

function successEnvelope<T>(
  statusCode: number,
  message: string,
  data: T,
): { success: true; statusCode: number; message: string; data: T } {
  return { success: true, statusCode, message, data };
}

function isPrismaUniqueViolation(error: unknown, targetFragment: string): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const target = error.meta?.target;
  const serialized = Array.isArray(target)
    ? target.join(",")
    : typeof target === "string"
      ? target
      : "";
  const constraint =
    typeof error.meta?.constraint === "string" ? error.meta.constraint : "";
  return (
    serialized.includes(targetFragment) || constraint.includes(targetFragment)
  );
}

async function readIdempotencyReplay(
  userId: string,
  scope: "CHECKOUT" | "ADMIN_REFUND",
  keyHash: string,
  requestHash: string,
): Promise<ServiceResponse | null> {
  const existing = await IdempotencyRepository.findByKey(
    userId,
    scope,
    keyHash,
  );
  if (!existing) return null;
  if (existing.requestHash !== requestHash) {
    throw new ConflictError(
      "Idempotency-Key was already used with a different request",
      "IDEMPOTENCY_KEY_REUSED",
    );
  }
  return { statusCode: existing.statusCode, body: existing.responseBody };
}

function requireAvailableCartLine(line: CartLineDTO): PreparedCheckoutLine {
  if (
    !line.available ||
    line.title === null ||
    line.slug === null ||
    line.unitPriceMinor === null ||
    line.currency === null ||
    line.lineTotalMinor === null ||
    line.shopId === null ||
    line.sellerId === null
  ) {
    throw new BadRequestError(
      "One or more cart items are no longer available",
      "cart",
    );
  }
  return {
    productId: line.productId,
    title: line.title,
    slug: line.slug,
    firstImage: line.firstImage,
    unitPriceMinor: line.unitPriceMinor,
    currency: line.currency,
    quantity: line.quantity,
    lineTotalMinor: line.lineTotalMinor,
    shopId: line.shopId,
    sellerId: line.sellerId,
  };
}

function buildOrderCreatedPayload(order: OrderWithDetails) {
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    customerEmail: order.customerEmail,
    status: "PENDING_PAYMENT" as const,
    currency: order.currency,
    subtotalAmountMinor: order.subtotalAmountMinor,
    shippingAmountMinor: order.shippingAmountMinor,
    totalAmountMinor: order.totalAmountMinor,
    shippingAddress: order.shippingAddress as unknown as {
      id: string;
      label: string | null;
      recipientName: string;
      phone: string;
      street: string;
      apartment: string | null;
      city: string;
      state: string | null;
      postalCode: string;
      country: string;
      isDefault: boolean;
    },
    expiresAt: order.expiresAt.toISOString(),
    createdAt: order.createdAt.toISOString(),
    sellerOrders: order.sellerOrders.map((sellerOrder) => ({
      sellerOrderId: sellerOrder.id,
      sellerId: sellerOrder.sellerId,
      shopId: sellerOrder.shopId,
      subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
      items: sellerOrder.items.map((item) => ({
        productId: item.productId,
        title: item.title,
        slug: item.slug,
        firstImage: item.firstImage,
        unitPriceMinor: item.unitPriceMinor,
        currency: item.currency,
        quantity: item.quantity,
        lineTotalMinor: item.lineTotalMinor,
        shopId: item.shopId,
        sellerId: item.sellerId,
      })),
    })),
  };
}

/**
 * Checkout creates the order (PENDING_PAYMENT), seller sub-orders, snapshot
 * items, and a PENDING payment row in ONE transaction. No provider call is
 * made here; `/orders/:id/pay` creates the Stripe PaymentIntent later.
 *
 * Stock is never decremented at checkout: a unit is reserved while it belongs
 * to an unexpired PENDING_PAYMENT order, derived live from order_items.
 */
async function checkout(params: {
  userId: string;
  customerEmail: string;
  idempotencyKey: string;
  requestBody: unknown;
}): Promise<ServiceResponse> {
  const { userId, customerEmail, idempotencyKey, requestBody } = params;
  const emailResult = z.email().safeParse(customerEmail);
  if (!emailResult.success) {
    throw new InternalServerError(
      "Access token does not contain a valid customer email",
    );
  }
  const verifiedCustomerEmail = emailResult.data;
  const keyHash = hashSha256Hex(idempotencyKey);
  const requestHash = hashRequestPayload(requestBody ?? {});

  const replay = await readIdempotencyReplay(
    userId,
    "CHECKOUT",
    keyHash,
    requestHash,
  );
  if (replay) return replay;

  const account = await IdentityClient.getAccountStatus(userId);
  if (!account) {
    throw new NotFoundError("Account not found", "user");
  }
  if (!account.emailVerifiedAt) {
    throw new ForbiddenError(
      "Verify your email address before placing an order",
      "EMAIL_NOT_VERIFIED",
    );
  }
  if (account.deletedAt) {
    throw new ForbiddenError("Account has been deleted", "ACCOUNT_DELETED");
  }
  if (account.suspendedAt) {
    throw new ForbiddenError("Account is suspended", "ACCOUNT_SUSPENDED");
  }
  if (!account.shippingAddress) {
    throw new BadRequestError(
      "Add a default shipping address before checkout",
      "shippingAddress",
    );
  }

  const cart = await CartService.getCart(userId);
  if (cart.lines.length === 0) {
    // A concurrent duplicate with the same Idempotency-Key may have committed
    // and cleared the cart after our initial lookup missed. Converge on that
    // stored response instead of reporting the cart as empty.
    const concurrentReplay = await readIdempotencyReplay(
      userId,
      "CHECKOUT",
      keyHash,
      requestHash,
    );
    if (concurrentReplay) return concurrentReplay;
    throw new BadRequestError("Cart is empty", "cart");
  }

  const lines: PreparedCheckoutLine[] = [];
  let currency: string | null = null;
  for (const cartLine of cart.lines) {
    const line = requireAvailableCartLine(cartLine);
    if (line.sellerId === userId) {
      throw new ForbiddenError(
        "You cannot purchase your own products",
        "SELF_PURCHASE",
      );
    }
    if (currency === null) {
      currency = line.currency;
    } else if (line.currency !== currency) {
      throw new BadRequestError(
        "All cart items must use the same currency",
        "currency",
      );
    }
    lines.push(line);
  }
  if (!currency) {
    throw new BadRequestError("Cart is empty", "cart");
  }
  if (!config.payment.supported_currencies.includes(currency)) {
    throw new BadRequestError("Currency is not supported", "currency");
  }

  const subtotalAmountMinor = lines.reduce(
    (sum, line) => sum + line.lineTotalMinor,
    0,
  );
  if (subtotalAmountMinor <= 0) {
    throw new BadRequestError(
      "Order total must be greater than zero",
      "total",
    );
  }
  const shippingAmountMinor = 0;
  const totalAmountMinor = subtotalAmountMinor + shippingAmountMinor;

  const sellerMap = new Map<string, PreparedSellerOrder>();
  for (const line of lines) {
    const key = `${line.sellerId}:${line.shopId}`;
    const existing = sellerMap.get(key);
    if (existing) {
      existing.items.push(line);
      existing.subtotalAmountMinor += line.lineTotalMinor;
    } else {
      sellerMap.set(key, {
        sellerId: line.sellerId,
        shopId: line.shopId,
        subtotalAmountMinor: line.lineTotalMinor,
        items: [line],
      });
    }
  }
  const sellerOrders = [...sellerMap.values()];

  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.payment.window_ms);
  const productIds = lines.map((line) => line.productId).sort();

  let lastCollisionError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const orderNumber = generateOrderNumber(now);
    try {
      const committed = await prisma.$transaction(async (tx) => {
        const inventoryRows = await InventoryRepository.lockByProductIds(
          tx,
          productIds,
        );
        const inventoryByProduct = new Map(
          inventoryRows.map((row) => [row.productId, row]),
        );
        const activeReservations =
          await OrderItemRepository.sumActiveReservations(
            productIds,
            now,
            tx,
          );

        for (const line of lines) {
          const inventory = inventoryByProduct.get(line.productId);
          if (!inventory || inventory.sellerId !== line.sellerId) {
            throw new ConflictError(
              `Insufficient stock for product ${line.productId}`,
              "INSUFFICIENT_STOCK",
            );
          }
          const reserved = activeReservations.get(line.productId) ?? 0;
          if (inventory.stockOnHand - reserved < line.quantity) {
            throw new ConflictError(
              `Insufficient stock for product ${line.productId}`,
              "INSUFFICIENT_STOCK",
            );
          }
        }

        const created = await OrderRepository.createOrder(tx, {
          orderNumber,
          userId,
          customerEmail: verifiedCustomerEmail,
          currency,
          subtotalAmountMinor,
          shippingAmountMinor,
          totalAmountMinor,
          shippingAddress:
            account.shippingAddress as unknown as Prisma.InputJsonValue,
          expiresAt,
          sellerOrders: sellerOrders.map((sellerOrder) => ({
            sellerId: sellerOrder.sellerId,
            shopId: sellerOrder.shopId,
            subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
            items: sellerOrder.items.map((item) => ({
              productId: item.productId,
              shopId: item.shopId,
              sellerId: item.sellerId,
              title: item.title,
              slug: item.slug,
              firstImage: item.firstImage,
              unitPriceMinor: item.unitPriceMinor,
              currency: item.currency,
              quantity: item.quantity,
              lineTotalMinor: item.lineTotalMinor,
            })),
          })),
        });

        await PaymentService.createPending(tx, {
          orderId: created.id,
          userId,
          amountMinor: totalAmountMinor,
          currency,
          provider: config.payment.provider,
        });

        const order = await OrderRepository.findById(created.id, tx);
        if (!order) {
          throw new InternalServerError("Order could not be reloaded");
        }
        const responseBody = successEnvelope(
          201,
          "Order created",
          toOrderDTO(order),
        );

        await IdempotencyRepository.create(tx, {
          userId,
          scope: "CHECKOUT",
          keyHash,
          requestHash,
          statusCode: 201,
          responseBody: responseBody as unknown as Prisma.InputJsonValue,
        });

        await writeOrderCreated(tx, buildOrderCreatedPayload(order));
        return responseBody;
      });

      try {
        await CartService.clearCart(userId);
      } catch (error) {
        logger.warn("Cart clear failed after committed checkout", {
          userId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      triggerOutbox();
      return { statusCode: 201, body: committed };
    } catch (error) {
      if (isPrismaUniqueViolation(error, "orderNumber") && attempt < 2) {
        lastCollisionError = error;
        continue;
      }
      // A concurrent duplicate with the same Idempotency-Key can lose the
      // inventory race after the winner commits and reserves the last unit.
      // Re-check the stored replay before surfacing the stock conflict so a
      // retried request converges on the original 201 response instead of 409.
      const duplicateKeyViolation = isPrismaUniqueViolation(error, "keyHash");
      const lostStockRace =
        error instanceof ConflictError && error.field === "INSUFFICIENT_STOCK";
      if (duplicateKeyViolation || lostStockRace) {
        const concurrentReplay = await readIdempotencyReplay(
          userId,
          "CHECKOUT",
          keyHash,
          requestHash,
        );
        if (concurrentReplay) return concurrentReplay;
        if (duplicateKeyViolation) {
          throw new ConflictError(
            "Idempotency-Key was already used",
            "IDEMPOTENCY_KEY_REUSED",
          );
        }
      }
      throw error;
    }
  }
  throw lastCollisionError instanceof Error
    ? lastCollisionError
    : new InternalServerError("Could not generate a unique order number");
}

async function expireOrderIfOverdue(
  orderId: string,
  now: Date,
): Promise<OrderWithDetails | null> {
  const outcome = await prisma.$transaction(async (tx) => {
    const locked = await OrderRepository.lockById(tx, orderId);
    if (
      !locked ||
      locked.status !== "PENDING_PAYMENT" ||
      locked.expiresAt.getTime() > now.getTime()
    ) {
      return { changed: false, order: locked };
    }

    await OrderRepository.updateOrder(tx, orderId, {
      status: "CANCELLED",
      cancelReason: "PAYMENT_EXPIRED",
      cancelledAt: now,
    });
    await SellerOrderRepository.updateManyForOrder(
      tx,
      orderId,
      { status: "PENDING_PAYMENT" },
      { status: "CANCELLED" },
    );
    if (locked.payment && locked.payment.status === "PENDING") {
      await PaymentService.markCancelled(tx, locked.payment.id);
    }
    await writeOrderCancelled(tx, {
      orderId: locked.id,
      orderNumber: locked.orderNumber,
      userId: locked.userId,
      reason: "PAYMENT_EXPIRED",
      cancelledAt: now.toISOString(),
    });
    const reloaded = await OrderRepository.findById(orderId, tx);
    return { changed: true, order: reloaded ?? locked };
  });

  if (outcome.changed) triggerOutbox();
  return outcome.order;
}

async function expireOverdueOrdersForUser(
  userId: string,
  now: Date,
): Promise<void> {
  const overdue = await OrderRepository.listOverduePendingForUser(userId, now);
  for (const order of overdue) {
    await expireOrderIfOverdue(order.id, now);
  }
}

async function listOrders(
  userId: string,
  params: { status?: string; cursor?: string; limit: number },
): Promise<{
  data: OrderDTO[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const now = new Date();
  await expireOverdueOrdersForUser(userId, now);
  const result = await OrderRepository.listByUser({ userId, ...params });
  return {
    data: result.data.map(toOrderDTO),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function getOrder(userId: string, orderId: string): Promise<OrderDTO> {
  let order = await OrderRepository.findOwnedById(userId, orderId);
  if (!order) {
    throw new NotFoundError("Order not found", "id");
  }
  const now = new Date();
  if (
    order.status === "PENDING_PAYMENT" &&
    order.expiresAt.getTime() <= now.getTime()
  ) {
    const expired = await expireOrderIfOverdue(order.id, now);
    order =
      expired && expired.userId === userId
        ? expired
        : await OrderRepository.findOwnedById(userId, orderId);
  }
  if (!order) {
    throw new NotFoundError("Order not found", "id");
  }
  return toOrderDTO(order);
}

async function cancelOrder(userId: string, orderId: string): Promise<OrderDTO> {
  const now = new Date();
  const outcome = await prisma.$transaction(async (tx) => {
    const locked = await OrderRepository.lockById(tx, orderId);
    if (!locked || locked.userId !== userId) {
      throw new NotFoundError("Order not found", "id");
    }
    if (locked.status === "CANCELLED") {
      return { changed: false, order: locked };
    }
    if (locked.status !== "PENDING_PAYMENT") {
      throw new ConflictError(
        "Order cannot be cancelled in its current state",
        "ORDER_NOT_CANCELLABLE",
      );
    }

    const reason =
      locked.expiresAt.getTime() <= now.getTime()
        ? "PAYMENT_EXPIRED"
        : "CUSTOMER_CANCELLED";
    await OrderRepository.updateOrder(tx, orderId, {
      status: "CANCELLED",
      cancelReason: reason,
      cancelledAt: now,
    });
    await SellerOrderRepository.updateManyForOrder(
      tx,
      orderId,
      { status: "PENDING_PAYMENT" },
      { status: "CANCELLED" },
    );
    if (locked.payment && locked.payment.status === "PENDING") {
      await PaymentService.markCancelled(tx, locked.payment.id);
    }
    await writeOrderCancelled(tx, {
      orderId: locked.id,
      orderNumber: locked.orderNumber,
      userId: locked.userId,
      reason,
      cancelledAt: now.toISOString(),
    });
    const reloaded = await OrderRepository.findById(orderId, tx);
    return { changed: true, order: reloaded ?? locked };
  });

  if (outcome.changed) triggerOutbox();
  if (!outcome.order) {
    throw new NotFoundError("Order not found", "id");
  }
  return toOrderDTO(outcome.order);
}

async function payOrder(
  userId: string,
  orderId: string,
): Promise<PaymentIntentResponseDTO> {
  const order = await OrderRepository.findOwnedById(userId, orderId);
  if (!order) {
    throw new NotFoundError("Order not found", "id");
  }
  const now = new Date();
  if (
    order.status === "PENDING_PAYMENT" &&
    order.expiresAt.getTime() <= now.getTime()
  ) {
    await expireOrderIfOverdue(order.id, now);
    throw new ConflictError("Order has expired", "ORDER_EXPIRED");
  }
  if (order.status !== "PENDING_PAYMENT") {
    throw new ConflictError(
      "Order is not awaiting payment",
      "ORDER_NOT_PAYABLE",
    );
  }
  if (!order.payment) {
    throw new InternalServerError("Order has no payment record");
  }

  const payment = order.payment;
  return PaymentService.preparePaymentIntent({
    payment,
    orderId: order.id,
    assertOrderPayable: async (tx: PrismaTransactionClient) => {
      const locked = await OrderRepository.lockById(tx, orderId);
      if (!locked || locked.userId !== userId) {
        throw new NotFoundError("Order not found", "id");
      }
      if (locked.status !== "PENDING_PAYMENT") {
        throw new ConflictError(
          "Order is not awaiting payment",
          "ORDER_NOT_PAYABLE",
        );
      }
      if (locked.expiresAt.getTime() <= Date.now()) {
        throw new ConflictError("Order has expired", "ORDER_EXPIRED");
      }
      if (!locked.payment) {
        throw new InternalServerError("Order has no payment record");
      }
    },
  });
}

async function listAdminOrders(params: {
  status?: string;
  userId?: string;
  cursor?: string;
  limit: number;
}): Promise<{
  data: AdminOrderDTO[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const result = await OrderRepository.listAdmin(params);
  return {
    data: result.data.map(toAdminOrderDTO),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function getAdminOrder(orderId: string): Promise<AdminOrderDTO> {
  const order = await OrderRepository.findById(orderId);
  if (!order) {
    throw new NotFoundError("Order not found", "id");
  }
  return toAdminOrderDTO(order);
}

async function refundOrderByAdmin(params: {
  adminId: string;
  orderId: string;
  idempotencyKey: string;
  requestBody: unknown;
}): Promise<ServiceResponse> {
  const { adminId, orderId, idempotencyKey, requestBody } = params;
  const keyHash = hashSha256Hex(idempotencyKey);
  const requestHash = hashRequestPayload({
    orderId,
    body: requestBody ?? {},
  });

  const replay = await readIdempotencyReplay(
    adminId,
    "ADMIN_REFUND",
    keyHash,
    requestHash,
  );
  if (replay) return replay;

  const order = await OrderRepository.findById(orderId);
  if (!order) {
    throw new NotFoundError("Order not found", "id");
  }
  if (order.status !== "PAID" && order.status !== "COMPLETED") {
    throw new ConflictError(
      "Order is not refundable in its current state",
      "ORDER_NOT_REFUNDABLE",
    );
  }
  const payment = order.payment;
  if (!payment || payment.status !== "SUCCEEDED") {
    throw new ConflictError(
      "Order payment is not refundable",
      "ORDER_NOT_REFUNDABLE",
    );
  }
  if (!payment.providerPaymentId) {
    throw new InternalServerError("Paid order has no provider payment id");
  }

  // Provider call is outside the DB transaction; the deterministic idempotency
  // key makes retries and concurrent admin attempts return the same refund.
  const refundKey = `order:refund:admin:${payment.id}`;
  const refund = await PaymentService.refundProviderPayment({
    providerPaymentId: payment.providerPaymentId,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    idempotencyKey: refundKey,
    metadata: {
      orderId: order.id,
      paymentId: payment.id,
      reason: "ADMIN_REFUND",
    },
  });

  try {
    const responseBody = await prisma.$transaction(async (tx) => {
      const lockedOrder = await OrderRepository.lockById(tx, orderId);
      if (!lockedOrder) {
        throw new NotFoundError("Order not found", "id");
      }
      const lockedPayment = await PaymentService.lockByOrderId(tx, orderId);
      if (!lockedPayment) {
        throw new InternalServerError("Order has no payment record");
      }
      if (
        lockedOrder.status === "REFUNDED" ||
        lockedPayment.status === "REFUNDED"
      ) {
        throw new ConflictError(
          "Order has already been refunded",
          "ORDER_ALREADY_REFUNDED",
        );
      }
      if (
        (lockedOrder.status !== "PAID" &&
          lockedOrder.status !== "COMPLETED") ||
        lockedPayment.status !== "SUCCEEDED"
      ) {
        throw new ConflictError(
          "Order is not refundable in its current state",
          "ORDER_NOT_REFUNDABLE",
        );
      }

      const refundedAt = new Date();
      const unshippedSellerOrders = lockedOrder.sellerOrders.filter(
        (sellerOrder) =>
          sellerOrder.status !== "SHIPPED" &&
          sellerOrder.status !== "DELIVERED",
      );
      const restockByProduct = new Map<string, number>();
      for (const sellerOrder of unshippedSellerOrders) {
        for (const item of sellerOrder.items) {
          restockByProduct.set(
            item.productId,
            (restockByProduct.get(item.productId) ?? 0) + item.quantity,
          );
        }
      }
      const restockIds = [...restockByProduct.keys()].sort();
      if (restockIds.length > 0) {
        const rows = await InventoryRepository.lockByProductIds(tx, restockIds);
        if (rows.length !== restockIds.length) {
          throw new InternalServerError(
            "Inventory row missing for refunded order item",
          );
        }
        for (const productId of restockIds) {
          const quantity = restockByProduct.get(productId) ?? 0;
          const affected = await InventoryRepository.incrementStock(
            tx,
            productId,
            quantity,
          );
          if (affected !== 1) {
            throw new InternalServerError(
              "Inventory restock failed for refunded order item",
            );
          }
        }
      }

      const marked = await PaymentService.markRefunded(
        tx,
        lockedPayment.id,
        refund.providerRefundId,
        refundedAt,
      );
      if (marked !== 1) {
        throw new ConflictError(
          "Payment is not refundable in its current state",
          "ORDER_NOT_REFUNDABLE",
        );
      }
      await PaymentService.appendRefund(tx, {
        paymentId: lockedPayment.id,
        orderId,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        providerReference: refund.providerRefundId,
        idempotencyKey: `order:refund:admin:${lockedPayment.id}`,
      });
      await OrderRepository.updateOrder(tx, orderId, {
        status: "REFUNDED",
        refundedAt,
      });
      await SellerOrderRepository.updateManyForOrder(
        tx,
        orderId,
        {},
        { status: "REFUNDED" },
      );

      const data: RefundResponseDTO = {
        orderId: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        status: "REFUNDED",
        paymentId: lockedPayment.id,
        provider: lockedPayment.provider,
        providerRefundId: refund.providerRefundId,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        refundedAt: refundedAt.toISOString(),
        restockedSellerOrderIds: unshippedSellerOrders.map((so) => so.id),
      };
      const body = successEnvelope(200, "Order refunded", data);

      await IdempotencyRepository.create(tx, {
        userId: adminId,
        scope: "ADMIN_REFUND",
        keyHash,
        requestHash,
        statusCode: 200,
        responseBody: body as unknown as Prisma.InputJsonValue,
      });
      await writeOrderRefunded(tx, {
        orderId: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        userId: lockedOrder.userId,
        paymentId: lockedPayment.id,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        reason: "ADMIN_REFUND",
        refundedAt: refundedAt.toISOString(),
      });
      await writePaymentRefunded(tx, {
        paymentId: lockedPayment.id,
        orderId,
        userId: lockedOrder.userId,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        provider: lockedPayment.provider,
        providerRefundId: refund.providerRefundId,
        reason: "ADMIN_REFUND",
        refundedAt: refundedAt.toISOString(),
      });
      return body;
    });

    triggerOutbox();
    logger.info("Admin refunded order", {
      adminId,
      orderId,
      paymentId: payment.id,
      restockedSellerOrders: (
        responseBody.data as RefundResponseDTO
      ).restockedSellerOrderIds.length,
    });
    return { statusCode: 200, body: responseBody };
  } catch (error) {
    const existing = await readIdempotencyReplay(
      adminId,
      "ADMIN_REFUND",
      keyHash,
      requestHash,
    );
    if (existing) return existing;
    throw error;
  }
}

async function listSellerOrders(
  sellerId: string,
  params: { status?: string; cursor?: string; limit: number },
): Promise<{
  data: SellerOrderDTOView[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const result = await SellerOrderRepository.listBySeller({
    sellerId,
    limit: params.limit,
    ...(params.status !== undefined ? { status: params.status } : {}),
    ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
  });
  return {
    data: result.data.map(toSellerOrderListDTO),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function getSellerOrder(
  sellerId: string,
  sellerOrderId: string,
): Promise<SellerOrderDTOView> {
  const sellerOrder = await SellerOrderRepository.findByIdForSeller(
    sellerOrderId,
    sellerId,
  );
  if (!sellerOrder) {
    throw new NotFoundError("Seller order not found", "id");
  }
  return toSellerOrderDetailDTO(sellerOrder);
}

type SellerFulfillmentTarget = "PROCESSING" | "SHIPPED" | "DELIVERED";

/** Fulfillment transitions; PAID may skip straight to SHIPPED. */
const FULFILLMENT_TRANSITIONS: Record<
  string,
  readonly SellerFulfillmentTarget[]
> = {
  PAID: ["PROCESSING", "SHIPPED"],
  PROCESSING: ["SHIPPED"],
  SHIPPED: ["DELIVERED"],
};

async function updateSellerOrderStatus(params: {
  sellerId: string;
  sellerOrderId: string;
  status: SellerFulfillmentTarget;
}): Promise<SellerOrderDTOView> {
  const { sellerId, sellerOrderId, status } = params;
  const outcome = await prisma.$transaction(async (tx) => {
    // Lock the parent order before the sub-order (same order as payment and
    // refund flows) to avoid cross-flow deadlocks.
    const snapshot = await SellerOrderRepository.findByIdForSellerInTx(
      tx,
      sellerOrderId,
      sellerId,
    );
    if (!snapshot) {
      throw new NotFoundError("Seller order not found", "id");
    }
    const lockedOrder = await OrderRepository.lockById(tx, snapshot.orderId);
    const locked = await SellerOrderRepository.lockByIdForSeller(
      tx,
      sellerOrderId,
      sellerId,
    );
    if (!lockedOrder || !locked) {
      throw new NotFoundError("Seller order not found", "id");
    }
    if (lockedOrder.status !== "PAID") {
      throw new ConflictError(
        "Order is not in a fulfillable state",
        "ORDER_NOT_FULFILLABLE",
      );
    }
    const allowed = FULFILLMENT_TRANSITIONS[locked.status] ?? [];
    if (!allowed.includes(status)) {
      throw new ConflictError(
        `Cannot transition seller order from ${locked.status} to ${status}`,
        "INVALID_STATUS_TRANSITION",
      );
    }

    await SellerOrderRepository.updateStatus(tx, sellerOrderId, { status });
    let fulfilled = false;
    let completedAt: Date | null = null;

    if (status === "DELIVERED") {
      // Any seller order that is not yet DELIVERED keeps the order PAID.
      const notDelivered = await SellerOrderRepository.countByOrderAndStatuses(
        lockedOrder.id,
        [
          "PENDING_PAYMENT",
          "PAID",
          "PROCESSING",
          "SHIPPED",
          "CANCELLED",
          "REFUNDED",
        ],
        tx,
      );
      if (notDelivered === 0) {
        completedAt = new Date();
        await OrderRepository.updateOrder(tx, lockedOrder.id, {
          status: "COMPLETED",
          completedAt,
        });
        await writeOrderFulfilled(tx, {
          orderId: lockedOrder.id,
          orderNumber: lockedOrder.orderNumber,
          userId: lockedOrder.userId,
          completedAt: completedAt.toISOString(),
        });
        fulfilled = true;
      }
    }

    const fresh = await SellerOrderRepository.findByIdForSellerInTx(
      tx,
      sellerOrderId,
      sellerId,
    );
    if (!fresh) {
      throw new InternalServerError("Seller order could not be reloaded");
    }
    return { fresh, fulfilled };
  });

  if (outcome.fulfilled) triggerOutbox();
  return toSellerOrderDetailDTO(outcome.fresh);
}

export const OrderService = {
  checkout,
  listOrders,
  getOrder,
  cancelOrder,
  payOrder,
  listSellerOrders,
  getSellerOrder,
  updateSellerOrderStatus,
  listAdminOrders,
  getAdminOrder,
  refundOrderByAdmin,
};
