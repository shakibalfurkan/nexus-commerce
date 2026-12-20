import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import { AddressController } from "./address.controller.js";
import { AddressValidation } from "./address.validation.js";

/**
 * Shipping addresses for the authenticated account, mounted at
 * `/users/me/addresses`. The user id always comes from the JWT. Admin-only
 * accounts have no addresses, so only CUSTOMER/SELLER sessions pass.
 */
const router: Router = Router();

router.use(authenticate, requireRole(UserRoles.CUSTOMER, UserRoles.SELLER));

router.get("/", AddressController.listAddresses);

router.post(
  "/",
  validateRequest(AddressValidation.createAddressSchema),
  AddressController.createAddress,
);

router.get(
  "/:id",
  validateRequest(AddressValidation.addressIdParamSchema),
  AddressController.getAddress,
);

router.patch(
  "/:id",
  validateRequest(AddressValidation.updateAddressSchema),
  AddressController.updateAddress,
);

router.delete(
  "/:id",
  validateRequest(AddressValidation.addressIdParamSchema),
  AddressController.deleteAddress,
);

export const AddressRoutes = router;
