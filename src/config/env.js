import "dotenv/config";

const required = ["MONGODB_URI", "DB_NAME", "CLIENT_URL", "STRIPE_SECRET_KEY"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Missing environment variables: ${missing.join(", ")}`);
}

const stripSlash = (url) => url.trim().replace(/\/+$/, "");
const clientUrl = stripSlash(process.env.CLIENT_URL);

export const env = {
  port: Number(process.env.PORT) || 8000,
  isProduction: process.env.NODE_ENV === "production",
  mongoUri: process.env.MONGODB_URI,
  dbName: process.env.DB_NAME,
  clientUrl,
  corsOrigins: [
    clientUrl,
    ...(process.env.CORS_ORIGINS || "").split(",").filter(Boolean).map(stripSlash),
  ],
  stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  currency: (process.env.STRIPE_CURRENCY || "bdt").toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  // Tried in order. The second one covers the times Google reports the first as overloaded.
  geminiModels: [process.env.GEMINI_MODEL || "gemini-3.8-flash", process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite"],
  imgbbApiKey: process.env.IMGBB_API_KEY || "",
};
