import type { Request, Response } from "express";
import { BadRequestError } from "@nexus/errors";
import { catchAsync, sendResponse } from "@nexus/service-kit";
import { AdminInviteService } from "./adminInvite.service.js";
import type { IAdminInviteAcceptDTO } from "./adminInvite.interface.js";

const createInvite = catchAsync(async (req: Request, res: Response) => {
  const result = await AdminInviteService.createInvite(
    req.body.email,
    req.user!.id,
  );

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Invite created and emailed to the invitee",
    data: result,
  });
});

const validateInvite = catchAsync(async (req: Request, res: Response) => {
  const token = req.params.token;

  if (typeof token !== "string" || !token) {
    throw new BadRequestError("Invite token is required", "token");
  }

  const result = await AdminInviteService.validateInvite(token);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: result.valid
      ? "Invite is valid"
      : "Invite is invalid, expired or already used",
    data: result,
  });
});

/**
 * Creates the admin account. No session is issued on purpose: admins must sign
 * in through `POST /admins/login`, which carries the stricter lockout policy.
 */
const acceptInvite = catchAsync(async (req: Request, res: Response) => {
  const token = req.params.token;

  if (typeof token !== "string" || !token) {
    throw new BadRequestError("Invite token is required", "token");
  }

  const payload: IAdminInviteAcceptDTO = {
    password: req.body.password,
    name: req.body.name,
  };

  const result = await AdminInviteService.acceptInvite(token, payload);

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Admin account created. Please sign in.",
    data: result,
  });
});

export const AdminInviteController = {
  createInvite,
  validateInvite,
  acceptInvite,
};
