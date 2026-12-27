export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest = (message, details) => new ApiError(400, "BAD_REQUEST", message, details);
  static unauthorized = (message = "Please log in to continue.") => new ApiError(401, "UNAUTHORIZED", message);
  static forbidden = (message = "You do not have permission to do this.", code = "FORBIDDEN") =>
    new ApiError(403, code, message);
  static notFound = (what = "Resource") => new ApiError(404, "NOT_FOUND", `${what} not found.`);
  static conflict = (message, code = "CONFLICT") => new ApiError(409, code, message);
  static gateway = (message, code = "GATEWAY_ERROR") => new ApiError(502, code, message);
}
