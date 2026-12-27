import mongoose from "mongoose";
import multer from "multer";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

export const notFound = (req, _res, next) =>
  next(new ApiError(404, "ROUTE_NOT_FOUND", `No route for ${req.method} ${req.path}`));

function normalize(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.CastError) {
    return ApiError.badRequest("Some of the submitted data is invalid.");
  }
  if (err instanceof multer.MulterError) {
    return ApiError.badRequest(err.code === "LIMIT_FILE_SIZE" ? "The file is too large." : "Upload failed.");
  }
  if (err?.code === 11000) return ApiError.conflict("This record already exists.", "DUPLICATE");
  if (err?.type === "entity.parse.failed") return ApiError.badRequest("Malformed JSON body.");
  if (err?.type === "entity.too.large") return new ApiError(413, "TOO_LARGE", "Request body is too large.");
  return null;
}

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, _next) => {
  const known = normalize(err);
  if (!known || known.status >= 500) console.error(`${req.method} ${req.path}`, err);
  const error = known ?? new ApiError(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.");
  res.status(error.status).json({
    success: false,
    error: {
      code: error.code,
      message: error.message,
      details: error.details,
      ...(!known && !env.isProduction ? { debug: err?.message } : {}),
    },
  });
};
