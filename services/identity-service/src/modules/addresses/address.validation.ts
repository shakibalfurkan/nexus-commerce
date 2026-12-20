import { z } from "zod";
import { uuidField, phoneField } from "../users/accountFields.js";

const nullableTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional();

const recipientNameField = z
  .string()
  .trim()
  .min(1, "Recipient name is required")
  .max(100, "Recipient name must not exceed 100 characters");

const streetField = z
  .string()
  .trim()
  .min(1, "Street is required")
  .max(200, "Street must not exceed 200 characters");

const cityField = z
  .string()
  .trim()
  .min(1, "City is required")
  .max(100, "City must not exceed 100 characters");

const postalCodeField = z
  .string()
  .trim()
  .min(1, "Postal code is required")
  .max(20, "Postal code must not exceed 20 characters");

const countryField = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{2}$/, "Country must be a two-letter ISO 3166-1 alpha-2 code"),
  );

const addressBodyFields = {
  label: nullableTrimmed(50),
  recipientName: recipientNameField,
  phone: phoneField,
  street: streetField,
  apartment: nullableTrimmed(100),
  city: cityField,
  state: nullableTrimmed(100),
  postalCode: postalCodeField,
  country: countryField,
};

export const AddressValidation = {
  createAddressSchema: z.object({
    body: z
      .object({
        ...addressBodyFields,
        isDefault: z.boolean().optional(),
      })
      .strict(),
  }),

  updateAddressSchema: z.object({
    params: z.object({ id: uuidField }),
    body: z
      .object({
        label: nullableTrimmed(50),
        recipientName: recipientNameField.optional(),
        phone: phoneField.optional(),
        street: streetField.optional(),
        apartment: nullableTrimmed(100),
        city: cityField.optional(),
        state: nullableTrimmed(100),
        postalCode: postalCodeField.optional(),
        country: countryField.optional(),
        isDefault: z.boolean().optional(),
      })
      .strict()
      .refine((body) => Object.keys(body).length > 0, {
        message: "At least one field is required",
      }),
  }),

  addressIdParamSchema: z.object({
    params: z.object({ id: uuidField }),
  }),
};
