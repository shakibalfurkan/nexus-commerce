/** Fields collected by the customer registration form. */
export interface ICustomerRegisterRequestDTO {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  marketingOptIn: boolean;
}

export interface IVerifyRegistrationDTO {
  email: string;
  otp: string;
}
/** Internal (auth-service → user-service) customer account provisioning. */
export interface ProvisionCustomerProfileInput {
  id: string;
  email: string;
  password?: string;
  firstName: string;
  lastName: string;
  phone?: string | undefined;
  avatar?: string | undefined;
  dateOfBirth?: string | undefined;
}

/** Authenticated customer attaching a seller profile to their own account. */
export interface BecomeSellerInput {
  firstName: string;
  lastName: string;
  phone?: string | undefined;
  bio?: string | undefined;
}
