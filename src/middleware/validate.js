import { ApiError } from "../utils/ApiError.js";

// Parsed, stripped input lands on req.valid.{body,query,params}.
export const validate = (schemas) => (req, _res, next) => {
  req.valid ??= {};
  for (const [part, schema] of Object.entries(schemas)) {
    const result = schema.safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
      throw ApiError.badRequest(details[0].message, details);
    }
    req.valid[part] = result.data;
  }
  next();
};
