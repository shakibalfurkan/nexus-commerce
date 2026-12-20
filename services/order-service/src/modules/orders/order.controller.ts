import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import type { PaymentIntentResponseDTO } from "../payments/payment.dto.js";
import { OrderService, type ServiceResponse } from "./order.service.js";
import type { OrderDTO, AdminOrderDTO, SellerOrderDTOView } from "./order.dto.js";

function sendServiceResponse(res: Response, result: ServiceResponse): void {
  // Checkout and admin refund persist and replay the exact JSON envelope.
  res.status(result.statusCode).json(result.body);
}

const checkout = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderService.checkout({
    userId: req.user!.id,
    customerEmail: req.user!.email,
    idempotencyKey: req.idempotencyKey!,
    requestBody: req.body ?? {},
  });
  sendServiceResponse(res, result);
});

const listOrders = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await OrderService.listOrders(req.user!.id, {
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status } : {}),
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
  });
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Orders retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  });
});

const getOrder = catchAsync(async (req: Request, res: Response) => {
  const order: OrderDTO = await OrderService.getOrder(
    req.user!.id,
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Order retrieved",
    data: order,
  });
});

const payOrder = catchAsync(async (req: Request, res: Response) => {
  const intent: PaymentIntentResponseDTO = await OrderService.payOrder(
    req.user!.id,
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Payment intent ready",
    data: intent,
  });
});

const cancelOrder = catchAsync(async (req: Request, res: Response) => {
  const order: OrderDTO = await OrderService.cancelOrder(
    req.user!.id,
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Order cancelled",
    data: order,
  });
});

const listSellerOrders = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await OrderService.listSellerOrders(req.user!.id, {
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status } : {}),
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
  });
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Seller orders retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  });
});

const getSellerOrder = catchAsync(async (req: Request, res: Response) => {
  const sellerOrder: SellerOrderDTOView = await OrderService.getSellerOrder(
    req.user!.id,
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Seller order retrieved",
    data: sellerOrder,
  });
});

const updateSellerOrderStatus = catchAsync(
  async (req: Request, res: Response) => {
    const body = req.body as {
      status: "PROCESSING" | "SHIPPED" | "DELIVERED";
    };
    const sellerOrder: SellerOrderDTOView =
      await OrderService.updateSellerOrderStatus({
        sellerId: req.user!.id,
        sellerOrderId: req.params.id as string,
        status: body.status,
      });
    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: "Seller order status updated",
      data: sellerOrder,
    });
  },
);

const listAdminOrders = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await OrderService.listAdminOrders({
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status } : {}),
    ...(typeof q.userId === "string" ? { userId: q.userId } : {}),
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
  });
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Orders retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  });
});

const getAdminOrder = catchAsync(async (req: Request, res: Response) => {
  const order: AdminOrderDTO = await OrderService.getAdminOrder(
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Order retrieved",
    data: order,
  });
});

const refundOrderByAdmin = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderService.refundOrderByAdmin({
    adminId: req.user!.id,
    orderId: req.params.id as string,
    idempotencyKey: req.idempotencyKey!,
    requestBody: req.body ?? {},
  });
  sendServiceResponse(res, result);
});

export const OrderController = {
  checkout,
  listOrders,
  getOrder,
  payOrder,
  cancelOrder,
  listSellerOrders,
  getSellerOrder,
  updateSellerOrderStatus,
  listAdminOrders,
  getAdminOrder,
  refundOrderByAdmin,
};
