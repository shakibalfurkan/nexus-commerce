import { z } from "zod";
import { uuidField } from "./accountFields.js";

export const UserValidation = {
  suspendSchema: z.object({
    body: z
      .object({
        reason: z
          .string()
          .trim()
          .min(1, "Suspension reason is required")
          .max(500, "Suspension reason must not exceed 500 characters"),
      })
      .strict(),
    params: z.object({ id: uuidField }),
  }),

  userIdParamSchema: z.object({
    params: z.object({ id: uuidField }),
  }),
};
