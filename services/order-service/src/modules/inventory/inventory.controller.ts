import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { InventoryService } from "./inventory.service.js";

const listSellerInventory = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await InventoryService.listSellerInventory(req.user!.id, {
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
  });
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Inventory retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  });
});

const getSellerInventoryItem = catchAsync(
  async (req: Request, res: Response) => {
    const result = await InventoryService.getSellerInventoryItem(
      req.user!.id,
      req.params.productId as string,
    );
    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: "Inventory item retrieved",
      data: result,
    });
  },
);

const setSellerStock = catchAsync(async (req: Request, res: Response) => {
  const body = req.body as { stockOnHand: number };
  const result = await InventoryService.setSellerStock(
    req.user!.id,
    req.params.productId as string,
    body.stockOnHand,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Inventory updated",
    data: result,
  });
});

export const InventoryController = {
  listSellerInventory,
  getSellerInventoryItem,
  setSellerStock,
};
