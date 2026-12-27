import mongoose from "mongoose";
import { env } from "./env.js";

let connecting = null;

// Reuses one connection across requests, which also suits serverless hosts.
export async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  connecting ??= mongoose
    .connect(env.mongoUri, { dbName: env.dbName, serverSelectionTimeoutMS: 10000 })
    .finally(() => {
      connecting = null;
    });
  await connecting;
  return mongoose.connection;
}

export const inTransaction = (work) => mongoose.connection.transaction(work);
