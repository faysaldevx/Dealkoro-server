import { z } from "zod";

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
export const idParams = z.object({ id: objectId });

// Empty query-string values ("?category=") mean "no filter".
export const optional = (schema) => z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

export const pageQuery = {
  page: optional(z.coerce.number().int().min(1).max(10000)).transform((v) => v ?? 1),
  limit: optional(z.coerce.number().int().min(1).max(50)).transform((v) => v ?? 12),
};

export const pageMeta = ({ page, limit }, total) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

// User input must never be interpreted as a pattern.
export const containsRegex = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

export async function paginate(query, filter, model, paging) {
  const [items, total] = await Promise.all([
    query.skip((paging.page - 1) * paging.limit).limit(paging.limit),
    model.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(paging, total) };
}
