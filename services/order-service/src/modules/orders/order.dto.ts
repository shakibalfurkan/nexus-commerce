import { InternalServerError } from "@nexus/errors";
import {
  OrderShippingAddressSnapshotSchema,
  type OrderShippingAddressSnapshot,
} from "@nexus/event-contracts";
import type { OrderItem } from "../../generated/prisma/client.js";
import type { OrderWithDetails } from "../../repositories/order.js";
import type {
  SellerOrderListItem,
  SellerOrderWithDetails,
} from "../../repositories/sellerOrder.js";
import {
  toAdminPaymentDTO,
  toPaymentSummaryDTO,
  type AdminPaymentDTO,
  type PaymentSummaryDTO,
} from "../payments/payment.dto.js";

export type ShippingAddressDTO = OrderShippingAddressSnapshot;

function parseAddress(value: unknown): ShippingAddressDTO {
  const parsed = OrderShippingAddressSnapshotSchema.safeParse(value);
  if (!parsed.success) {
    throw new InternalServerError("Stored shipping address snapshot is invalid");
  }
  return parsed.data;
}

export interface OrderItemDTO {
  id: string;
  productId: string;
  shopId: string;
  sellerId: string;
  title: string;
  slug: string;
  firstImage: string | null;
  unitPriceMinor: number;
  currency: string;
  quantity: number;
  lineTotalMinor: number;
}

function toOrderItemDTO(item: OrderItem): OrderItemDTO {
  return {
    id: item.id,
    productId: item.productId,
    shopId: item.shopId,
    sellerId: item.sellerId,
    title: item.title,
    slug: item.slug,
    firstImage: item.firstImage,
    unitPriceMinor: item.unitPriceMinor,
    currency: item.currency,
    quantity: item.quantity,
    lineTotalMinor: item.lineTotalMinor,
  };
}

export interface SellerOrderDTO {
  id: string;
  sellerId: string;
  shopId: string;
  status: string;
  subtotalAmountMinor: number;
  items: OrderItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  userId: string;
  customerEmail: string;
  status: OrderWithDetails["status"];
  currency: string;
  subtotalAmountMinor: number;
  shippingAmountMinor: number;
  totalAmountMinor: number;
  shippingAddress: ShippingAddressDTO;
  cancelReason: string | null;
  expiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  refundedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  sellerOrders: SellerOrderDTO[];
  payment: PaymentSummaryDTO | null;
}

export interface AdminOrderDTO extends Omit<OrderDTO, "payment"> {
  payment: AdminPaymentDTO | null;
}

function baseOrderFields(order: OrderWithDetails) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    customerEmail: order.customerEmail,
    status: order.status,
    currency: order.currency,
    subtotalAmountMinor: order.subtotalAmountMinor,
    shippingAmountMinor: order.shippingAmountMinor,
    totalAmountMinor: order.totalAmountMinor,
    shippingAddress: parseAddress(order.shippingAddress),
    cancelReason: order.cancelReason,
    expiresAt: order.expiresAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    cancelledAt: order.cancelledAt?.toISOString() ?? null,
    refundedAt: order.refundedAt?.toISOString() ?? null,
    completedAt: order.completedAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    sellerOrders: order.sellerOrders.map((sellerOrder) => ({
      id: sellerOrder.id,
      sellerId: sellerOrder.sellerId,
      shopId: sellerOrder.shopId,
      status: sellerOrder.status,
      subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
      items: sellerOrder.items.map(toOrderItemDTO),
      createdAt: sellerOrder.createdAt.toISOString(),
      updatedAt: sellerOrder.updatedAt.toISOString(),
    })),
  };
}

export function toOrderDTO(order: OrderWithDetails): OrderDTO {
  return {
    ...baseOrderFields(order),
    payment: order.payment ? toPaymentSummaryDTO(order.payment) : null,
  };
}

export function toAdminOrderDTO(order: OrderWithDetails): AdminOrderDTO {
  return {
    ...baseOrderFields(order),
    payment: order.payment ? toAdminPaymentDTO(order.payment) : null,
  };
}

export interface SellerOrderDTOView {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  status: string;
  currency: string;
  subtotalAmountMinor: number;
  shippingAddress: ShippingAddressDTO;
  orderCreatedAt: string;
  paidAt: string | null;
  completedAt: string | null;
  items: OrderItemDTO[];
  createdAt: string;
  updatedAt: string;
  cancelReason: string | null;
  cancelledAt: string | null;
  refundedAt: string | null;
  expiresAt: string;
}

function toSellerItems(
  sellerOrder: SellerOrderWithDetails | SellerOrderListItem,
): OrderItemDTO[] {
  return sellerOrder.items.map(toOrderItemDTO);
}

export function toSellerOrderDetailDTO(
  sellerOrder: SellerOrderWithDetails,
): SellerOrderDTOView {
  return {
    id: sellerOrder.id,
    orderId: sellerOrder.orderId,
    orderNumber: sellerOrder.order.orderNumber,
    orderStatus: sellerOrder.order.status,
    status: sellerOrder.status,
    currency: sellerOrder.order.currency,
    subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
    shippingAddress: parseAddress(sellerOrder.order.shippingAddress),
    orderCreatedAt: sellerOrder.order.createdAt.toISOString(),
    paidAt: sellerOrder.order.paidAt?.toISOString() ?? null,
    completedAt: sellerOrder.order.completedAt?.toISOString() ?? null,
    items: toSellerItems(sellerOrder),
    createdAt: sellerOrder.createdAt.toISOString(),
    updatedAt: sellerOrder.updatedAt.toISOString(),
    cancelReason: sellerOrder.order.cancelReason,
    cancelledAt: sellerOrder.order.cancelledAt?.toISOString() ?? null,
    refundedAt: sellerOrder.order.refundedAt?.toISOString() ?? null,
    expiresAt: sellerOrder.order.expiresAt.toISOString(),
  };
}

export function toSellerOrderListDTO(
  sellerOrder: SellerOrderListItem,
): SellerOrderDTOView {
  return {
    id: sellerOrder.id,
    orderId: sellerOrder.orderId,
    orderNumber: sellerOrder.order.orderNumber,
    orderStatus: sellerOrder.order.status,
    status: sellerOrder.status,
    currency: sellerOrder.order.currency,
    subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
    shippingAddress: parseAddress(sellerOrder.order.shippingAddress),
    orderCreatedAt: sellerOrder.order.createdAt.toISOString(),
    paidAt: sellerOrder.order.paidAt?.toISOString() ?? null,
    completedAt: sellerOrder.order.completedAt?.toISOString() ?? null,
    items: toSellerItems(sellerOrder),
    createdAt: sellerOrder.createdAt.toISOString(),
    updatedAt: sellerOrder.updatedAt.toISOString(),
    cancelReason: sellerOrder.order.cancelReason,
    cancelledAt: sellerOrder.order.cancelledAt?.toISOString() ?? null,
    refundedAt: sellerOrder.order.refundedAt?.toISOString() ?? null,
    expiresAt: sellerOrder.order.expiresAt.toISOString(),
  };
}
