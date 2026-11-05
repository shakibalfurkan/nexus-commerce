import { Router } from "express";
import { AuthRoutes } from "../modules/auth/auth.route.js";
import { CustomerRoutes } from "../modules/customer/customer.route.js";
import { SellerRoutes } from "../modules/seller/seller.route.js";
import { AdminRoutes } from "../modules/admin/admin.route.js";
import { UserRoutes } from "../modules/users/user.route.js";
import { DeadLetterRoutes } from "../modules/dead-letter-event/deadLetter.route.js";

const globalRouter: Router = Router();

const moduleRoutes = [
  { path: "/auth", route: AuthRoutes },
  { path: "/customers", route: CustomerRoutes },
  { path: "/sellers", route: SellerRoutes },
  { path: "/admins", route: AdminRoutes },
  { path: "/users", route: UserRoutes },
  { path: "/dead-letters", route: DeadLetterRoutes },
];

moduleRoutes.forEach((route) => globalRouter.use(route.path, route.route));

export default globalRouter;
