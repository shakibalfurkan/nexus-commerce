export interface CartLineDTO {
  productId: string;
  quantity: number;
  available: boolean;
  unavailableReason: string | null;
  title: string | null;
  slug: string | null;
  firstImage: string | null;
  unitPriceMinor: number | null;
  currency: string | null;
  lineTotalMinor: number | null;
  shopId: string | null;
  sellerId: string | null;
}

export interface CartDTO {
  lines: CartLineDTO[];
  itemCount: number;
  currency: string | null;
  subtotalAmountMinor: number;
}
