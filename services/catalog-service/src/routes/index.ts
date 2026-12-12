import { Router } from "express";

/**
 * Module routers mount here as they land (identity pattern). Each module's
 * route file owns ALL of its surfaces (public/sellers/customers/admins) so
 * the role decision stays visible in one place per module.
 */
const globalRouter: Router = Router();

export default globalRouter;
