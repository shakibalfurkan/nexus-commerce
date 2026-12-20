import { Router } from "express";
import { CartRoutes } from "../modules/cart/cart.route.js";
import { InventoryRoutes } from "../modules/inventory/inventory.route.js";
import { OrderRoutes } from "../modules/orders/order.route.js";

const globalRouter: Router = Router();

globalRouter.use(CartRoutes);
globalRouter.use(InventoryRoutes);
globalRouter.use(OrderRoutes);

export default globalRouter;
