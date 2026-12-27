import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { connectDB } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { generalLimiter } from "./middleware/rateLimit.js";
import assistantRoutes from "./modules/aiAssistant/assistant.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import categoryRoutes from "./modules/categories/categories.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import listingRoutes from "./modules/listings/listings.routes.js";
import messageRoutes from "./modules/messages/messages.routes.js";
import notificationRoutes from "./modules/notifications/notifications.routes.js";
import orderRoutes from "./modules/orders/orders.routes.js";
import paymentRoutes from "./modules/payments/payments.routes.js";
import reviewRoutes from "./modules/reviews/reviews.routes.js";
import applicationRoutes from "./modules/sellerApplications/sellerApplications.routes.js";
import uploadRoutes from "./modules/uploads/uploads.routes.js";
import userRoutes from "./modules/users/users.routes.js";
import wishlistRoutes from "./modules/wishlist/wishlist.routes.js";
import { ApiError } from "./utils/ApiError.js";
import { ok } from "./utils/respond.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: env.corsOrigins }));
app.use(express.json({ limit: "100kb" }));

app.get("/", (_req, res) => ok(res, { name: "Bechedaw API" }));

app.use(async (_req, _res, next) => {
  await connectDB().catch((err) => {
    console.error("MongoDB connection failed:", err.message);
    throw new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable. Please try again.");
  });
  next();
});

app.get("/health", (_req, res) =>
  ok(res, { status: "ok", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected", uptime: process.uptime() }),
);

app.use("/api", generalLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/seller-applications", applicationRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/assistant", assistantRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
