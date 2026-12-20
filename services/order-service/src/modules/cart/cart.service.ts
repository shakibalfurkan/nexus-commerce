import { BadRequestError, NotFoundError } from "@nexus/errors";
import config from "../../config/index.js";
import { CatalogClient } from "../../lib/catalogClient.js";
import * as CartRepository from "../../repositories/cart.js";
import type { CartDTO, CartLineDTO } from "./cart.dto.js";

const MAX_CART_LINES = 50;

/**
 * Cart mutations are single Redis hash writes with an exact quantity (never a
 * read-modify-write) plus a TTL refresh. Product data is always resolved from
 * catalog-service so client-supplied prices are never trusted.
 */
async function getCart(userId: string): Promise<CartDTO> {
  const lines = await CartRepository.getCart(userId);
  if (lines.length === 0) {
    return { lines: [], itemCount: 0, currency: null, subtotalAmountMinor: 0 };
  }

  const result = await CatalogClient.getProductSnapshots(
    lines.map((line) => line.productId),
  );
  const byId = new Map(result.items.map((item) => [item.productId, item]));

  const dtoLines: CartLineDTO[] = lines.map((line) => {
    const product = byId.get(line.productId);
    if (!product) {
      return {
        productId: line.productId,
        quantity: line.quantity,
        available: false,
        unavailableReason: "PRODUCT_NOT_FOUND",
        title: null,
        slug: null,
        firstImage: null,
        unitPriceMinor: null,
        currency: null,
        lineTotalMinor: null,
        shopId: null,
        sellerId: null,
      };
    }

    let unavailableReason: string | null = null;
    if (product.status !== "ACTIVE") {
      unavailableReason = "PRODUCT_UNAVAILABLE";
    } else if (
      product.shopStatus !== "ACTIVE" ||
      product.shopAccountHidden
    ) {
      unavailableReason = "SHOP_UNAVAILABLE";
    }

    return {
      productId: line.productId,
      quantity: line.quantity,
      available: unavailableReason === null,
      unavailableReason,
      title: product.title,
      slug: product.slug,
      firstImage: product.firstImage,
      unitPriceMinor: product.priceAmountMinor,
      currency: product.priceCurrency,
      lineTotalMinor: product.priceAmountMinor * line.quantity,
      shopId: product.shopId,
      sellerId: product.sellerId,
    };
  });

  const itemCount = dtoLines.reduce((sum, line) => sum + line.quantity, 0);
  const availableCurrencies = new Set(
    dtoLines
      .filter((line) => line.available && line.currency)
      .map((line) => line.currency as string),
  );
  const currency =
    availableCurrencies.size === 1 ? ([...availableCurrencies][0] ?? null) : null;
  const subtotalAmountMinor = currency
    ? dtoLines
        .filter((line) => line.available && line.currency === currency)
        .reduce((sum, line) => sum + (line.lineTotalMinor ?? 0), 0)
    : 0;

  return {
    lines: dtoLines,
    itemCount,
    currency,
    subtotalAmountMinor,
  };
}

async function addItem(
  userId: string,
  input: { productId: string; quantity: number },
): Promise<CartDTO> {
  const snapshots = await CatalogClient.getProductSnapshots([input.productId]);
  const product = snapshots.items[0];
  if (!product) {
    throw new NotFoundError("Product not found", "productId");
  }
  if (
    product.status !== "ACTIVE" ||
    product.shopStatus !== "ACTIVE" ||
    product.shopAccountHidden
  ) {
    throw new BadRequestError("Product is not available", "productId");
  }
  if (!config.payment.supported_currencies.includes(product.priceCurrency)) {
    throw new BadRequestError("Product currency is not supported", "productId");
  }

  const existing = await CartRepository.getCartItemQuantity(
    userId,
    input.productId,
  );
  if (existing === null) {
    const count = await CartRepository.countCartItems(userId);
    if (count >= MAX_CART_LINES) {
      throw new BadRequestError(
        `Cart cannot contain more than ${MAX_CART_LINES} distinct items`,
        "cart",
      );
    }
  }

  await CartRepository.setCartItem(userId, input.productId, input.quantity);
  return getCart(userId);
}

async function updateItem(
  userId: string,
  productId: string,
  quantity: number,
): Promise<CartDTO> {
  const existing = await CartRepository.getCartItemQuantity(userId, productId);
  if (existing === null) {
    throw new NotFoundError("Cart item not found", "productId");
  }
  await CartRepository.setCartItem(userId, productId, quantity);
  return getCart(userId);
}

async function removeItem(userId: string, productId: string): Promise<CartDTO> {
  await CartRepository.removeCartItem(userId, productId);
  return getCart(userId);
}

async function clearCart(userId: string): Promise<CartDTO> {
  await CartRepository.clearCart(userId);
  return getCart(userId);
}

export const CartService = {
  getCart,
  addItem,
  updateItem,
  removeItem,
  clearCart,
};
