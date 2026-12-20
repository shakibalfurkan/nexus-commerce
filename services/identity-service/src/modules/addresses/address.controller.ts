import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { AddressService } from "./address.service.js";
import { AddressValidation } from "./address.validation.js";
import type {
  CreateAddressInput,
  UpdateAddressInput,
} from "./address.dto.js";

const listAddresses = catchAsync(async (req: Request, res: Response) => {
  const result = await AddressService.listAddresses(req.user!.id);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Addresses retrieved successfully",
    data: result,
  });
});

const getAddress = catchAsync(async (req: Request, res: Response) => {
  const result = await AddressService.getAddress(
    req.user!.id,
    req.params.id as string,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Address retrieved successfully",
    data: result,
  });
});

const createAddress = catchAsync(async (req: Request, res: Response) => {
  const parsed = AddressValidation.createAddressSchema.parse({
    body: req.body,
    params: req.params,
    query: req.query,
  });
  const result = await AddressService.createAddress(
    req.user!.id,
    parsed.body as CreateAddressInput,
  );
  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Address created successfully",
    data: result,
  });
});

const updateAddress = catchAsync(async (req: Request, res: Response) => {
  const parsed = AddressValidation.updateAddressSchema.parse({
    body: req.body,
    params: req.params,
    query: req.query,
  });
  const result = await AddressService.updateAddress(
    req.user!.id,
    req.params.id as string,
    parsed.body as UpdateAddressInput,
  );
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Address updated successfully",
    data: result,
  });
});

const deleteAddress = catchAsync(async (req: Request, res: Response) => {
  await AddressService.deleteAddress(req.user!.id, req.params.id as string);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Address deleted successfully",
    data: null,
  });
});

export const AddressController = {
  listAddresses,
  getAddress,
  createAddress,
  updateAddress,
  deleteAddress,
};
