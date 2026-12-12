import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { CategoryService } from "./category.service.js";
import type { CreateCategoryInput, UpdateCategoryInput } from "./category.types.js";

const createCategory = catchAsync(async (req: Request, res: Response) => {
  const result = await CategoryService.createCategory(req.body as CreateCategoryInput);
  sendResponse(res, { statusCode: 201, success: true, message: "Category created", data: result });
});

const listCategories = catchAsync(async (_req: Request, res: Response) => {
  const result = await CategoryService.listCategories();
  sendResponse(res, { statusCode: 200, success: true, message: "Categories retrieved", data: result });
});

const updateCategory = catchAsync(async (req: Request, res: Response) => {
  const result = await CategoryService.updateCategory(
    req.params.id as string,
    req.body as UpdateCategoryInput,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Category updated", data: result });
});

const deleteCategory = catchAsync(async (req: Request, res: Response) => {
  await CategoryService.deleteCategory(req.params.id as string);
  sendResponse(res, { statusCode: 200, success: true, message: "Category deleted", data: null });
});

export const CategoryController = {
  createCategory,
  listCategories,
  updateCategory,
  deleteCategory,
};
