import type { Request, Response } from "express";
import { BadRequestError } from "@nexus/errors";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { stagedFiles } from "../../middlewares/uploadImages.js";
import { ProductService } from "./product.service.js";
import type { CreateProductInput, UpdateProductInput } from "./product.types.js";
import type { PublicListQuery } from "./product.validation.js";

const createProduct = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.createProduct(req.user!.id, req.body as CreateProductInput);
  sendResponse(res, { statusCode: 201, success: true, message: "Product created", data: result });
});

const getOwnProduct = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.getOwnProduct(req.params.id as string, req.user!.id);
  sendResponse(res, { statusCode: 200, success: true, message: "Product retrieved", data: result });
});

const updateProduct = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.updateProduct(
    req.params.id as string,
    req.user!.id,
    req.body as UpdateProductInput,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Product updated", data: result });
});

const listOwnProducts = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ProductService.listOwnProducts(req.user!.id, {
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status } : {}),
    ...(typeof q.categoryId === "string" ? { categoryId: q.categoryId } : {}),
  });
  sendResponse(res, {
    statusCode: 200, success: true, message: "Products retrieved",
    data: result.data, meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const addProductImages = catchAsync(async (req: Request, res: Response) => {
  const files = stagedFiles(req);
  if (files.length === 0) throw new BadRequestError("No image files provided", "images");
  const result = await ProductService.addProductImages(req.user!.id, req.params.id as string, files);
  sendResponse(res, { statusCode: 200, success: true, message: "Images added", data: result });
});

const removeProductImage = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.removeProductImage(
    req.user!.id,
    req.params.id as string,
    req.body.url as string,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Image removed", data: result });
});

const listPublicProducts = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.listPublicProducts((req.validatedQuery ?? {}) as PublicListQuery);
  sendResponse(res, {
    statusCode: 200, success: true, message: "Products retrieved",
    data: result.data, meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const getPublicProduct = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.getPublicProduct(req.params.slug as string);
  sendResponse(res, { statusCode: 200, success: true, message: "Product retrieved", data: result });
});

const listAdminProducts = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ProductService.listAdminProducts({
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status } : {}),
    ...(typeof q.shopId === "string" ? { shopId: q.shopId } : {}),
    ...(typeof q.sellerId === "string" ? { sellerId: q.sellerId } : {}),
    ...(typeof q.categoryId === "string" ? { categoryId: q.categoryId } : {}),
  });
  sendResponse(res, {
    statusCode: 200, success: true, message: "Products retrieved",
    data: result.data, meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const adminSetProductStatus = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.adminSetProductStatus(
    req.params.id as string,
    req.body.status,
    req.user!.id,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Product status updated", data: result });
});

export const ProductController = {
  createProduct,
  getOwnProduct,
  updateProduct,
  listOwnProducts,
  addProductImages,
  removeProductImage,
  listPublicProducts,
  getPublicProduct,
  listAdminProducts,
  adminSetProductStatus,
};
