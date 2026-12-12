import { Router } from "express";
import { ShopRoutes } from "../modules/shop/shop.route.js";
import { CategoryRoutes } from "../modules/category/category.route.js";
import { ProductRoutes } from "../modules/product/product.route.js";
import { ReviewRoutes } from "../modules/review/review.route.js";
import { InternalRoutes } from "../modules/internal/internal.route.js";

const globalRouter: Router = Router();

const moduleRoutes = [
  { path: "/", route: ShopRoutes },
  { path: "/", route: CategoryRoutes },
  { path: "/", route: ProductRoutes },
  { path: "/", route: ReviewRoutes },
  { path: "/", route: InternalRoutes },
];

moduleRoutes.forEach((route) => globalRouter.use(route.path, route.route));

export default globalRouter;
