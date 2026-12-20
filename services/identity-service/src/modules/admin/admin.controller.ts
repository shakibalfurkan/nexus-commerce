import type { Request, Response } from "express";
import { catchAsync } from "@nexus/service-kit";
import { sendSessionResponse } from "../../utils/sendSessionResponse.js";
import { readRequestContext } from "../../utils/requestContext.js";
import { AdminService } from "./admin.service.js";

const loginAdmin = catchAsync(async (req: Request, res: Response) => {
  const context = readRequestContext(req);

  const result = await AdminService.adminLogin(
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

export const AdminController = {
  loginAdmin,
};
