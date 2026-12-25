import { BadRequestError } from "@nexus/errors";
import { AuthService } from "../auth/auth.service.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type {
  IAuthResult,
  ICredentialLoginInput,
  IRegisterSelfServiceRequestDTO,
  IRequestContext,
} from "../auth/auth.interface.js";
import {
  CLIENT_SURFACE,
  type TClientSurface,
} from "../../config/clientSurfaces.js";

/**
 * Seller-app flows. Registration reuses the shared self-service core and
 * assigns `[CUSTOMER, SELLER]` so the same account can also shop on the
 * customer storefront.
 */

const SELLER_SURFACE: TClientSurface = CLIENT_SURFACE.SELLER;

async function sellerRegisterRequest(
  payload: IRegisterSelfServiceRequestDTO,
  context: IRequestContext,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(SELLER_SURFACE, context);

  return AuthService.registerSelfService({
    role: [UserRoles.CUSTOMER, UserRoles.SELLER],
    activeRole: UserRoles.SELLER,
    surface: SELLER_SURFACE,
    email: payload.email,
    password: payload.password,
    name: payload.name,
    acceptTerms: payload.acceptTerms,
    marketingOptIn: payload.marketingOptIn,
  });
}

async function sellerLogin(
  payload: ICredentialLoginInput,
  context: IRequestContext,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(SELLER_SURFACE, context);

  const credential = await AuthService.verifyCredentials(
    payload.email,
    payload.password,
  );

  if (!credential.role.includes(UserRoles.SELLER)) {
    throw new BadRequestError(
      "This account does not have the seller role. Gain it to start selling.",
      "NO_SELLER_ROLE",
    );
  }

  return AuthService.completeLogin(credential, UserRoles.SELLER, SELLER_SURFACE);
}

export const SellerService = {
  sellerRegisterRequest,
  sellerLogin,
};
