import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const limiter = (windowMinutes, limit) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    skip: () => process.env.NODE_ENV === "test",
    // Signed-in users are counted individually, so people sharing an IP do not block each other.
    keyGenerator: (req) => (req.user ? String(req.user._id) : ipKeyGenerator(req.ip)),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment and try again." },
    },
  });

export const generalLimiter = limiter(1, 300);
export const checkoutLimiter = limiter(5, 20);
export const assistantLimiter = limiter(1, 12);
export const uploadLimiter = limiter(10, 40);
export const publicFormLimiter = limiter(15, 10);
