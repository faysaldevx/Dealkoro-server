import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { User } from "../modules/users/user.model.js";
import { ApiError } from "../utils/ApiError.js";

// Better Auth (in the Next.js app) signs the tokens; we verify them against its public keys.
const JWKS = createRemoteJWKSet(new URL(`${env.clientUrl}/api/auth/jwks`));

const INVALID_TOKEN = /^ERR_(JWT|JWS|JWKS_NO_MATCHING_KEY|JOSE_ALG|JOSE_NOT_SUPPORTED)/;

async function resolveUser(token) {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, JWKS, { issuer: env.clientUrl, audience: env.clientUrl }));
  } catch (err) {
    if (INVALID_TOKEN.test(err?.code ?? "")) {
      throw ApiError.unauthorized("Your session has expired. Please try again.");
    }
    // The key server being unreachable says nothing about the token, so this must not look like a 401.
    console.error("JWKS lookup failed:", err?.message);
    throw new ApiError(503, "AUTH_UNAVAILABLE", "We could not verify your session right now. Please retry.");
  }

  // Role and ban state come from the database, so admin decisions apply immediately.
  const user = /^[a-f\d]{24}$/i.test(payload.sub ?? "") ? await User.findById(payload.sub) : null;
  if (!user) throw ApiError.unauthorized("This account no longer exists.");
  if (user.isBanned) throw ApiError.forbidden("This account has been suspended.", "ACCOUNT_BANNED");
  return user;
}

const bearer = (req) => req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];

export const verifyToken = async (req, _res, next) => {
  const token = bearer(req);
  if (!token) throw ApiError.unauthorized();
  req.user = await resolveUser(token);
  next();
};

export const optionalAuth = async (req, _res, next) => {
  const token = bearer(req);
  if (token) req.user = await resolveUser(token).catch(() => undefined);
  next();
};

export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!roles.includes(req.user?.role)) throw ApiError.forbidden();
    next();
  };

const approvedSellerOnly = (req, _res, next) => {
  if (req.user?.role !== "seller") throw ApiError.forbidden("Only sellers can do this.");
  if (req.user.sellerStatus !== "approved") {
    throw ApiError.forbidden("Your seller account is not approved yet.", "SELLER_NOT_APPROVED");
  }
  next();
};

export const verifyAdmin = [verifyToken, requireRole("admin")];
export const verifySeller = [verifyToken, requireRole("seller")];
export const verifyApprovedSeller = [verifyToken, approvedSellerOnly];
// Sellers can shop too; admins cannot place orders.
export const verifyBuyer = [verifyToken, requireRole("user", "seller")];
