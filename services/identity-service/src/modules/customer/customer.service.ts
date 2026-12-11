import { BadRequestError } from "@nexus/errors";
import { AuthService } from "../auth/auth.service.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type {
  IAuthResult,
  ICredentialLoginInput,
  IRequestContext,
} from "../auth/auth.interface.js";
import type {
  ICustomerRegisterRequestDTO,
  IVerifyRegistrationDTO,
  BecomeSellerInput,
  ProvisionCustomerProfileInput,
} from "./customer.interface.js";
import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from "@nexus/errors";
import { prisma } from "../../lib/prisma.js";
import * as UserRepository from "../../repositories/user.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";
import { provisionAccount } from "../users/provisionAccount.js";
import type { UserResponseDTO } from "../users/user.dto.js";

/**
 * Customer-app flows. Registration keeps the existing CustomerRegisterRequest
 * shape (name, password confirmation, terms, marketing opt-in) and the existing
 * `identity:reg:CUSTOMER:<email>` cache convention; the OTP mechanics come from the
 * shared auth module.
 *
 * Every entry point takes the request context so the customer surface guard
 * runs exactly once, in one place, per request.
 */

const CUSTOMER_SURFACE = "customer-web";

function toRegistrationProfile(
  payload: ICustomerRegisterRequestDTO,
): Record<string, unknown> {
  return {
    firstName: payload.firstName,
    lastName: payload.lastName,
  };
}

async function customerRegisterRequest(
  payload: ICustomerRegisterRequestDTO,
  context: IRequestContext,
): Promise<void> {
  await AuthService.assertClientSurface(CUSTOMER_SURFACE, context);

  await AuthService.startRegistration({
    role: UserRoles.CUSTOMER,
    email: payload.email,
    password: payload.password,
    firstName: payload.firstName,
    profile: toRegistrationProfile(payload),
  });
}

async function verifyCustomerRegistration(
  payload: IVerifyRegistrationDTO,
  context: IRequestContext,
  requestId: string,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(CUSTOMER_SURFACE, context);

  return AuthService.completeRegistration({
    requestId,
    role: UserRoles.CUSTOMER,
    email: payload.email,
    otp: payload.otp,
  });
}

async function resendCustomerRegistrationOtp(
  email: string,
  context: IRequestContext,
): Promise<void> {
  await AuthService.assertClientSurface(CUSTOMER_SURFACE, context);
  await AuthService.resendRegistrationOtp(email, UserRoles.CUSTOMER);
}

/**
 * Dual-role safe: the password is verified once against the shared identity,
 * then this surface only checks that a customer profile exists. A missing one
 * is a distinguishable error (not a 401) so the storefront can offer to create
 * a profile instead of showing "wrong password".
 */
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
      "No customer profile exists for this account. Please create one to continue.",
      "NO_CUSTOMER_PROFILE",
    );
  }

  return AuthService.completeLogin(credential, UserRoles.CUSTOMER);
}

/**
 * Attach the SELLER role to the caller's account in one transaction with the
 * audit log and outbox event. No seller profile row is created — seller identity
 * is the SELLER value in User.role; bio and verification belong to catalog-service.
 */
async function becomeSeller(
  payload: BecomeSellerInput,
  actor: { id: string; email: string },
): Promise<UserResponseDTO> {
  const user = await UserRepository.findUserById(actor.id);

  if (!user) {
    throw new NotFoundError("User not found", "id");
  }

  const ADMIN_ROLES: readonly UserRoles[] = [UserRoles.ADMIN, UserRoles.SUPER_ADMIN];
  function isAdminRole(role: UserRoles): boolean {
    return ADMIN_ROLES.includes(role);
  }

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
    await UserRepository.addRole(actor.id, UserRoles.SELLER, tx);

    await writeAuditLog(tx, {
      actorId: actor.id,
      action: "SELLER_ROLE_ATTACHED",
      targetId: actor.id,
      targetType: "User",
      oldValues: { role: user.role },
      newValues: { role: [...user.role, UserRoles.SELLER] },
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.SELLER_ROLE_ATTACHED,
      aggregateId: actor.id,
      payload: { userId: actor.id, email: actor.email },
    });
  });

  triggerOutbox();

  const updated = await UserRepository.findUserById(actor.id);

  if (!updated) {
    throw new InternalServerError("Seller role attachment failed");
  }

  return updated;
}

export const CustomerService = {
  customerRegisterRequest,
  becomeSeller,
  verifyCustomerRegistration,
  resendCustomerRegistrationOtp,
  customerLogin,
};
