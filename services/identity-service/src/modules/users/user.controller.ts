import type { Request, Response } from "express";
import { catchAsync } from "@nexus/service-kit";
import { sendResponse } from "@nexus/service-kit";
import { UserService } from "./user.service.js";
import { AuthService } from "../auth/auth.service.js";

const getUserById = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;

  const result = await UserService.getUserById(id as string);

  if (!result) {
    sendResponse(res, {
      statusCode: 404,
      success: false,
      message: "User not found",
      data: null,
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User retrieved successfully",
    data: result,
  });
});

const deleteUser = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const actorId = req.user!.id;

  await UserService.deleteUser(id as string, actorId);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User deleted successfully",
    data: null,
  });
});

const hardDeleteUser = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const actorId = req.user!.id;

  await UserService.hardDeleteUser(id as string, actorId);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User permanently deleted",
    data: null,
  });
});

const restoreUser = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const actorId = req.user!.id;

  const result = await UserService.restoreUser(id as string, actorId, true);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User restored successfully",
    data: result,
  });
});

const suspendUser = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const actor = req.user!;

  const result = await UserService.suspendUser(
    id as string,
    actor.id,
    actor.role,
    req.body.reason,
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User suspended successfully",
    data: result,
  });
});

const reinstateUser = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const actor = req.user!;

  const result = await UserService.reinstateUser(
    id as string,
    actor.id,
    actor.role,
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User reinstated successfully",
    data: result,
  });
});

const getUserMe = catchAsync(async (req: Request, res: Response) => {
  const result =
    req.activeAccount ?? (await UserService.getUserById(req.user!.id));
  if (!result) {
    sendResponse(res, {
      statusCode: 404,
      success: false,
      message: "User not found",
      data: null,
    });
    return;
  }
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User retrieved successfully",
    data: result,
  });
});

const deleteMe = catchAsync(async (req: Request, res: Response) => {
  const id = req.user!.id;
  await UserService.deleteUser(id, id);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "User deleted successfully",
    data: null,
  });
});

const verifyMyEmail = catchAsync(async (req: Request, res: Response) => {
  const result = await AuthService.verifyEmail(req.user!.id, req.body.otp);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Email verified successfully",
    data: result,
  });
});

const resendMyEmailVerification = catchAsync(
  async (req: Request, res: Response) => {
    await AuthService.resendEmailVerification(req.user!.id);

    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: "Verification email sent",
      data: null,
    });
  },
);

/**
 * Signed internal lookup: fresh account state + default shipping address.
 * Consumed by catalog-service (shop creation gate) and order-service
 * (checkout), never exposed through the public gateway.
 */
const getAccountStatus = catchAsync(async (req: Request, res: Response) => {
  const result = await UserService.getAccountStatus(req.params.id as string);

  if (!result) {
    sendResponse(res, {
      statusCode: 404,
      success: false,
      message: "User not found",
      data: null,
    });
    return;
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Account status retrieved successfully",
    data: result,
  });
});

export const UserController = {
  getUserById,
  deleteUser,
  hardDeleteUser,
  restoreUser,
  suspendUser,
  reinstateUser,
  getUserMe,
  deleteMe,
  verifyMyEmail,
  resendMyEmailVerification,
  getAccountStatus,
};
