/**
 * Seller-app registration fields. Seller sign-up creates the account with
 * `[CUSTOMER, SELLER]`; profile/bio live in catalog-service.
 */
export interface ISellerRegisterRequestDTO {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  marketingOptIn: boolean;
}
