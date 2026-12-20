/** Fields collected by the customer registration form. */
export interface ICustomerRegisterRequestDTO {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  marketingOptIn: boolean;
}

/** Authenticated customer attaching the seller role to their own account. */
export interface BecomeSellerInput {
  acceptSellerTerms: boolean;
}
