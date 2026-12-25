export const CLIENT_TYPES = {
  CUSTOMER: "customer-web",
  SELLER: "seller-web",
  ADMIN: "admin-web",
} as const;

export type ClientType = (typeof CLIENT_TYPES)[keyof typeof CLIENT_TYPES];

export const CLIENT_TYPE_HEADER = "X-Client-Type";

export const USER_ROLES = {
  CUSTOMER: "CUSTOMER",
  SELLER: "SELLER",
  ADMIN: "ADMIN",
  SUPER_ADMIN: "SUPER_ADMIN",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const ADMIN_ROLES: readonly UserRole[] = [
  USER_ROLES.ADMIN,
  USER_ROLES.SUPER_ADMIN,
];

export const SELLER_ROLES: readonly UserRole[] = [USER_ROLES.SELLER];

export const AUTH_COOKIE_NAMES = {
  CUSTOMER_ACCESS: "customer_access",
  CUSTOMER_REFRESH: "customer_refresh",
  SELLER_ACCESS: "seller_access",
  SELLER_REFRESH: "seller_refresh",
  ADMIN_ACCESS: "admin_access",
  ADMIN_REFRESH: "admin_refresh",
} as const;
