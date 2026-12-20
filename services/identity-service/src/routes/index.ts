import { Router } from "express";
import { AuthRoutes } from "../modules/auth/auth.route.js";
import { CustomerRoutes } from "../modules/customer/customer.route.js";
import { SellerRoutes } from "../modules/seller/seller.route.js";
import { AdminRoutes } from "../modules/admin/admin.route.js";
import { UserSelfServiceRoutes } from "../modules/users/userSelfService.route.js";
import { UserAdminRoutes } from "../modules/users/userAdmin.route.js";
import { AddressRoutes } from "../modules/addresses/address.route.js";
import { InternalRoutes } from "../modules/internal/internal.route.js";
import { DeadLetterRoutes } from "../modules/dead-letter-event/deadLetter.route.js";

const globalRouter: Router = Router();

const moduleRoutes = [
  { path: "/auth", route: AuthRoutes },
  { path: "/customers", route: CustomerRoutes },
  { path: "/sellers", route: SellerRoutes },
  { path: "/admins", route: AdminRoutes },
  { path: "/users/me/addresses", route: AddressRoutes },
  { path: "/users/me", route: UserSelfServiceRoutes },
  { path: "/users", route: UserAdminRoutes },
  { path: "/internal", route: InternalRoutes },
  { path: "/dead-letters", route: DeadLetterRoutes },
];

moduleRoutes.forEach((route) => globalRouter.use(route.path, route.route));

export default globalRouter;
