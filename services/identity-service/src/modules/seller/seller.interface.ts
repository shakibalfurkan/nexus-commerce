/**
 * Seller-app registration fields.
 *
 * Seller-specific data is limited to what the user table can persist (name,
 * phone). Bio and verification belong to catalog-service, so they are not
 * collected here.
 */
export interface ISellerRegisterRequestDTO {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  phone?: string | undefined;
}

export interface IVerifyRegistrationDTO {
  email: string;
  otp: string;
}
