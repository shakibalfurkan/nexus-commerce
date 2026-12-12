import { ProductService } from "../product/product.service.js";

/**
 * order-service checkout snapshot. Ids are deduped preserving first-seen
 * order; unknown ids are reported in missingIds instead of failing the
 * batch, and every found product carries its status (incl. DRAFT/ARCHIVED)
 * so the caller decides purchasability — catalog never hides rows here.
 */
async function batchProducts(productIds: string[]) {
  const unique = [...new Set(productIds)];
  return ProductService.getProductSnapshots(unique);
}

export const InternalService = { batchProducts };
