import { Router } from "express";
import { ShopRoutes } from "../modules/shop/shop.route.js";
import { CategoryRoutes } from "../modules/category/category.route.js";
import { ProductRoutes } from "../modules/product/product.route.js";

const globalRouter: Router = Router();

const moduleRoutes = [
  { path: "/", route: ShopRoutes },
  { path: "/", route: CategoryRoutes },
  { path: "/", route: ProductRoutes },
];

moduleRoutes.forEach((route) => globalRouter.use(route.path, route.route));

export default globalRouter;
