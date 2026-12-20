import type { Request, Response } from "express";
import { catchAsync } from "@nexus/service-kit";
import { sendSessionResponse } from "../../utils/sendSessionResponse.js";
import { readRequestContext } from "../../utils/requestContext.js";
import type { IRegisterSelfServiceRequestDTO } from "../auth/auth.interface.js";
import { SellerService } from "./seller.service.js";

const registerSeller = catchAsync(async (req: Request, res: Response) => {
  const context = readRequestContext(req);
  const payload: IRegisterSelfServiceRequestDTO = {
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    confirmPassword: req.body.confirmPassword,
    acceptTerms: req.body.acceptTerms,
    marketingOptIn: req.body.marketingOptIn,
  };

  const result = await SellerService.sellerRegisterRequest(payload, context);

  sendSessionResponse(res, {
    result,
    clientType: context.clientType,
    statusCode: 201,
    message: "Seller account created. Verification OTP sent to your email.",
  });
});

const loginSellerApp = catchAsync(async (req: Request, res: Response) => {
  const context = readRequestContext(req);

  const result = await SellerService.sellerLogin(
    { email: req.body.email, password: req.body.password },
    context,
  );

  sendSessionResponse(res, {
    result,
    clientType: context.clientType,
    statusCode: 200,
    message: "Login successful",
  });
});

export const SellerController = {
  registerSeller,
  loginSellerApp,
};
