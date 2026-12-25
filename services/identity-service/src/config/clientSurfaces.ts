import config from "./index.js";

/** Stable `X-Client-Type` identifiers, one per frontend surface. */
export const CLIENT_SURFACE = {
  CUSTOMER: "customer-web",
  SELLER: "seller-web",
  ADMIN: "admin-web",
} as const;

export type TClientSurface =
  (typeof CLIENT_SURFACE)[keyof typeof CLIENT_SURFACE];

/** How a surface receives its session tokens from identity-service. */
export type TTokenDelivery = "body" | "cookie";

export interface IClientSurfaceConfig {
  /** Public origin of the app (trusted origin + links). */
  clientUrl: string;
  /** Storefront keeps tokens server-side; dashboards use httpOnly cookies. */
  tokenDelivery: TTokenDelivery;
  /** Surface-owned cookie names, derived from the matched route. */
  cookies: {
    access: string;
    refresh: string;
  };
}

export const clientSurfaces: Record<TClientSurface, IClientSurfaceConfig> = {
  [CLIENT_SURFACE.CUSTOMER]: {
    clientUrl: config.customer_client_url,
    tokenDelivery: "body",
    cookies: { access: "customer_access", refresh: "customer_refresh" },
  },
  [CLIENT_SURFACE.SELLER]: {
    clientUrl: config.seller_client_url,
    tokenDelivery: "cookie",
    cookies: { access: "seller_access", refresh: "seller_refresh" },
  },
  [CLIENT_SURFACE.ADMIN]: {
    clientUrl: config.admin_client_url,
    tokenDelivery: "cookie",
    cookies: { access: "admin_access", refresh: "admin_refresh" },
  },
};

export function isClientSurface(
  value: string | undefined,
): value is TClientSurface {
  return (
    value !== undefined &&
    Object.prototype.hasOwnProperty.call(clientSurfaces, value)
  );
}

export function getClientSurface(
  clientType: string | undefined,
): IClientSurfaceConfig | undefined {
  return isClientSurface(clientType)
    ? clientSurfaces[clientType]
    : undefined;
}
