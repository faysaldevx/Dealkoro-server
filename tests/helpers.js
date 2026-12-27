import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

// A stand-in for the Next.js app's JWKS endpoint, so real signature verification runs.
const { publicKey, privateKey } = await generateKeyPair("EdDSA", { extractable: true });
const other = await generateKeyPair("EdDSA", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "EdDSA" };
const jwksServer = http.createServer((_req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ keys: [jwk] }));
});
await new Promise((resolve) => jwksServer.listen(0, resolve));

process.env.CLIENT_URL = `http://localhost:${jwksServer.address().port}`;
process.env.NODE_ENV = "test";
process.env.STRIPE_SECRET_KEY = "sk_test_stubbed";
process.env.GEMINI_API_KEY = "";
// One database per test file, never the development one.
process.env.DB_NAME = `bechedaw_test_${process.pid}`;

const { default: app } = await import("../src/app.js");
const { default: mongoose } = await import("mongoose");
const { connectDB } = await import("../src/config/db.js");
const { stripe } = await import("../src/services/stripe.js");
const { User } = await import("../src/modules/users/user.model.js");
const { Listing } = await import("../src/modules/listings/listing.model.js");
const { Category } = await import("../src/modules/categories/category.model.js");
await connectDB();
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const base = `http://localhost:${server.address().port}/api`;

export const sign = (sub, { key = privateKey, expires = "5m", claims = {} } = {}) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "EdDSA", kid: "test" })
    .setSubject(String(sub))
    .setIssuer(process.env.CLIENT_URL)
    .setAudience(process.env.CLIENT_URL)
    .setExpirationTime(expires)
    .sign(key);
export const foreignKey = other.privateKey;

export async function call(method, path, { as, token, body } = {}) {
  const jwt = token ?? (as ? await sign(as._id) : null);
  const res = await fetch(base + path, {
    method,
    headers: { ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, data: json.data, meta: json.meta, error: json.error };
}

export const rawFetch = async (path, as) => fetch(base + path, { headers: { authorization: `Bearer ${await sign(as._id)}` } });

let n = 0;
export const makeUser = (fields = {}) => User.create({ name: "Test User", email: `u${++n}@test.dev`, ...fields });
export const makeSeller = (sellerStatus = "approved") => makeUser({ role: "seller", sellerStatus });
export const makeCategory = () => Category.create({ name: `Category ${++n}` });
export const makeListing = (seller, category, fields = {}) =>
  Listing.create({
    title: "Walton laptop", description: "A working laptop with charger", images: ["https://i.ibb.co/x/y.jpg"],
    price: 15000, categoryId: category._id, condition: "used", location: "Dhaka", sellerId: seller._id, status: "approved", ...fields,
  });

// In-memory Stripe with the parts of the API the service uses.
export const sessions = new Map();
export const gateway = { down: false };
const guard = () => {
  if (gateway.down) throw Object.assign(new Error("network"), { type: "StripeConnectionError" });
};
stripe.checkout.sessions.create = async (params) => {
  guard();
  const id = `cs_test_${String(sessions.size + 1).padStart(12, "0")}`;
  const session = {
    id, url: `https://checkout.stripe.com/${id}`, status: "open", payment_status: "unpaid", livemode: false,
    client_reference_id: params.client_reference_id, metadata: params.metadata, currency: params.line_items[0].price_data.currency,
    amount_total: params.line_items[0].price_data.unit_amount, payment_intent: null,
  };
  sessions.set(id, session);
  return session;
};
stripe.checkout.sessions.retrieve = async (id) => {
  guard();
  return sessions.get(id);
};
stripe.checkout.sessions.expire = async (id) => {
  guard();
  const session = sessions.get(id);
  if (session.status !== "open") throw new Error("not open");
  session.status = "expired";
  return session;
};
export const refunds = [];
stripe.refunds.create = async (params) => {
  guard();
  refunds.push(params);
  return { status: "succeeded" };
};
export const payAtStripe = (id) =>
  Object.assign(sessions.get(id), { status: "complete", payment_status: "paid", payment_intent: `pi_${id}` });

export async function teardown() {
  // Atlas users often lack dropDatabase; an empty database disappears by itself.
  await Promise.all(Object.values(mongoose.models).map((m) => m.collection.drop().catch(() => {})));
  await mongoose.disconnect();
  server.close();
  server.closeAllConnections();
  jwksServer.close();
  jwksServer.closeAllConnections();
}
