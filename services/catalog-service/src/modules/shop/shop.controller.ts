import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { BadRequestError } from "@nexus/errors";
import { stagedFiles } from "../../middlewares/uploadImages.js";
import { ShopService } from "./shop.service.js";
import type { CreateShopInput, UpdateShopInput } from "./shop.types.js";

const createShop = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.createShop(req.user!.id, req.body as CreateShopInput);
  sendResponse(res, { statusCode: 201, success: true, message: "Shop created", data: result });
});

const getOwnShop = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.getOwnShop(req.user!.id);
  sendResponse(res, { statusCode: 200, success: true, message: "Shop retrieved", data: result });
});

const updateOwnShop = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.updateOwnShop(req.user!.id, req.body as UpdateShopInput);
  sendResponse(res, { statusCode: 200, success: true, message: "Shop updated", data: result });
});

const updateOwnSettings = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.updateOwnSettings(req.user!.id, req.body.settings);
  sendResponse(res, { statusCode: 200, success: true, message: "Shop settings updated", data: result });
});

const setOwnShopStatus = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.setOwnShopStatus(req.user!.id, req.body.status);
  sendResponse(res, { statusCode: 200, success: true, message: "Shop status updated", data: result });
});

const getPublicShop = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.getPublicShop(req.params.slug as string);
  sendResponse(res, { statusCode: 200, success: true, message: "Shop retrieved", data: result });
});

const listPublicShops = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ShopService.listPublicShops({
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.q === "string" && q.q ? { q: q.q } : {}),
  });
  // meta type differs from data's row type — boundary cast (identity pattern).
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Shops retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const adminListShops = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ShopService.adminListShops({
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status as never } : {}),
  });
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Shops retrieved",
    data: result.data,
    meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const adminSetShopStatus = catchAsync(async (req: Request, res: Response) => {
  const result = await ShopService.adminSetShopStatus(
    req.params.id as string,
    req.body.status,
    req.user!.id,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Shop status updated", data: result });
});

const uploadShopImage = (kind: "logo" | "banner") =>
  catchAsync(async (req: Request, res: Response) => {
    const file = stagedFiles(req)[0];
    if (!file) throw new BadRequestError("No image file provided", "file");
    const result = await ShopService.uploadShopImage(req.user!.id, kind, file);
    sendResponse(res, { statusCode: 200, success: true, message: "Image uploaded", data: result });
  });

export const ShopController = {
  createShop,
  getOwnShop,
  updateOwnShop,
  updateOwnSettings,
  setOwnShopStatus,
  getPublicShop,
  listPublicShops,
  adminListShops,
  adminSetShopStatus,
  uploadShopImage,
};
