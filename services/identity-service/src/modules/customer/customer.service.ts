import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
} from "@nexus/errors";
import { AuthService } from "../auth/auth.service.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type {
  IAuthResult,
  ICredentialLoginInput,
  IRegisterSelfServiceRequestDTO,
  IRequestContext,
} from "../auth/auth.interface.js";
import type { BecomeSellerInput } from "./customer.interface.js";
import { prisma } from "../../lib/prisma.js";
import {
  CLIENT_SURFACE,
  type TClientSurface,
} from "../../config/clientSurfaces.js";
import * as UserRepository from "../../repositories/user.js";
import { isAdminRole } from "../users/userRoles.js";
import { requireActiveAccount } from "../users/activeAccount.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";
import type { UserResponseDTO } from "../users/user.dto.js";

/**
 * Customer-app flows. Registration creates the account immediately
 * (`emailVerifiedAt = null`) via the shared `registerSelfService` core and
 * sends the verification OTP; the customer can browse/cart/address before
 * verifying. Every entry point guards the customer surface once.
 */

const CUSTOMER_SURFACE: TClientSurface = CLIENT_SURFACE.CUSTOMER;

async function customerRegisterRequest(
  payload: IRegisterSelfServiceRequestDTO,
  context: IRequestContext,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(CUSTOMER_SURFACE, context);

  return AuthService.registerSelfService({
    role: [UserRoles.CUSTOMER],
    activeRole: UserRoles.CUSTOMER,
    surface: CUSTOMER_SURFACE,
    email: payload.email,
    password: payload.password,
    name: payload.name,
    acceptTerms: payload.acceptTerms,
    marketingOptIn: payload.marketingOptIn,
  });
}

async function customerLogin(
  payload: ICredentialLoginInput,
  context: IRequestContext,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(CUSTOMER_SURFACE, context);

  const credential = await AuthService.verifyCredentials(
    payload.email,
    payload.password,
  );

  if (!credential.role.includes(UserRoles.CUSTOMER)) {
    throw new BadRequestError(
      "No customer account exists for this email.",
      "NO_CUSTOMER_PROFILE",
    );
  }

  return AuthService.completeLogin(
    credential,
    UserRoles.CUSTOMER,
    CUSTOMER_SURFACE,
  );
}

/**
 * Attach the SELLER role to the caller's own account in one transaction with
 * the audit log and outbox event. Requires the seller-terms checkbox; the
 * flag is recorded in the audit metadata.
 */
async function becomeSeller(
  payload: BecomeSellerInput,
  actorId: string,
): Promise<UserResponseDTO> {
  if (!payload.acceptSellerTerms) {
    throw new BadRequestError(
      "You must accept the Seller Terms to become a seller",
      "acceptSellerTerms",
    );
  }

  const user = await requireActiveAccount(actorId);

  if (user.role.some(isAdminRole)) {
    throw new ForbiddenError(
      "Admin identities cannot gain customer or seller roles",
    );
  }

  if (user.role.includes(UserRoles.SELLER)) {
    throw new ConflictError(
      "This account already has the seller role",
      "sellerRole",
    );
  }

  await prisma.$transaction(async (tx) => {
    await UserRepository.addRole(actorId, UserRoles.SELLER, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "user.became_seller",
      targetId: actorId,
      targetType: "User",
      oldValues: { role: user.role },
      newValues: { role: [...user.role, UserRoles.SELLER] },
      metadata: {
        acceptSellerTerms: payload.acceptSellerTerms,
      },
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.SELLER_ROLE_ATTACHED,
      aggregateId: actorId,
      payload: { userId: actorId, email: user.email },
    });
  });
  triggerOutbox();

  const updated = await UserRepository.findUserById(actorId);

  if (!updated) {
    throw new InternalServerError("Seller role attachment failed");
  }

  return updated;
}

export const CustomerService = {
  customerRegisterRequest,
  becomeSeller,
  customerLogin,
};
