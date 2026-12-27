export const ROLES = ["user", "seller", "admin"];
export const SELLER_STATUSES = ["pending", "approved", "rejected"];
export const CONDITIONS = ["new", "like-new", "used", "refurbished"];
export const LISTING_STATUSES = ["pending", "approved", "rejected", "sold", "active"];
// The only statuses the public can see and buy.
export const PUBLIC_LISTING_STATUSES = ["approved", "active"];
export const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"];
export const ORDER_PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"];
export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];
export const TIMEZONE = "Asia/Dhaka";

// Stripe accepts at most 8 digits in minor units, and rejects very small charges.
export const MIN_PRICE = 100;
export const MAX_PRICE = 999999;
