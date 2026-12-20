import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { CartService } from "./cart.service.js";

const getCart = catchAsync(async (req: Request, res: Response) => {
  const result = await CartService.getCart(req.user!.id);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Cart retrieved",
    data: result,
  });
});

const addItem = catchAsync(async (req: Request, res: Response) => {
  const body = req.body as { productId: string; quantity: number };
  const result = await CartService.addItem(req.user!.id, body);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Cart updated",
    data: result,
  });
});

const updateItem = catchAsync(async (req: Request, res: Response) => {
  const body = req.body as { quantity: number };
  const result = await CartService.updateItem(
    req.user!.id,
    req.params.productId as string,
    body.quantity,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Cart updated",
    data: result,
  });
});

const removeItem = catchAsync(async (req: Request, res: Response) => {
  const result = await CartService.removeItem(
    req.user!.id,
    req.params.productId as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Cart item removed",
    data: result,
  });
});

const clearCart = catchAsync(async (req: Request, res: Response) => {
  const result = await CartService.clearCart(req.user!.id);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Cart cleared",
    data: result,
  });
});

export const CartController = {
  getCart,
  addItem,
  updateItem,
  removeItem,
  clearCart,
};
