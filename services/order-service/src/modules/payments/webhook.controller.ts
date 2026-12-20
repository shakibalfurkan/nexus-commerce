import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { WebhookService } from "./webhook.service.js";

const headerValue = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const handleStripeWebhook = catchAsync(
  async (req: Request, res: Response) => {
    const payload = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.isBuffer(req.rawBody)
        ? req.rawBody
        : undefined;
    const signature = headerValue(req.headers["stripe-signature"]);

    const result = await WebhookService.handleWebhook(payload, signature);
    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: "Webhook received",
      data: result,
    });
  },
);

export const WebhookController = {
  handleStripeWebhook,
};
