import type { Request, Response } from "express";
import { catchAsync } from "@nexus/service-kit";
import { sendResponse } from "@nexus/service-kit";
import { sendSessionResponse } from "../../utils/sendSessionResponse.js";
import { readRequestContext } from "../../utils/requestContext.js";
import { CustomerService } from "./customer.service.js";
import type { IRegisterSelfServiceRequestDTO } from "../auth/auth.interface.js";
import type { BecomeSellerInput } from "./customer.interface.js";

const registerCustomer = catchAsync(async (req: Request, res: Response) => {
  const context = readRequestContext(req);
  const payload: IRegisterSelfServiceRequestDTO = {
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    confirmPassword: req.body.confirmPassword,
    acceptTerms: req.body.acceptTerms,
    marketingOptIn: req.body.marketingOptIn,
  };

  const result = await CustomerService.customerRegisterRequest(
    payload,
    context,
  );

  sendSessionResponse(res, {
    result,
    clientType: context.clientType,
    statusCode: 201,
    message: "Account created. Verification OTP sent to your email.",
  });
});

const loginCustomerApp = catchAsync(async (req: Request, res: Response) => {
  const context = readRequestContext(req);

  const result = await CustomerService.customerLogin(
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

/**
 * Authenticated CUSTOMER attaching the SELLER role to their own account.
 * Ownership is enforced by using the token's subject — no id is accepted from
 * the body, so this endpoint cannot be used to modify someone else's account.
 */
const becomeSeller = catchAsync(async (req: Request, res: Response) => {
  const payload: BecomeSellerInput = {
    acceptSellerTerms: req.body.acceptSellerTerms,
  };

  const result = await CustomerService.becomeSeller(payload, req.user!.id);

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message:
      "Seller role attached to your account. You can now sign in as a seller.",
    data: result,
  });
});

export const CustomerController = {
  registerCustomer,
  becomeSeller,
  loginCustomerApp,
};
