import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { InternalService } from "./internal.service.js";

const batchProducts = catchAsync(async (req: Request, res: Response) => {
  const result = await InternalService.batchProducts(req.body.productIds as string[]);
  sendResponse(res, { statusCode: 200, success: true, message: "Product snapshots retrieved", data: result });
});

export const InternalController = { batchProducts };
