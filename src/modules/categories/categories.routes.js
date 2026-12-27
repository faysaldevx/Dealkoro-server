import { Router } from "express";
import { z } from "zod";
import { verifyAdmin } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import * as service from "./categories.service.js";

const body = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(50),
  description: z.string().trim().max(300).default(""),
  image: z.union([z.literal(""), z.url({ protocol: /^https$/ })]).default(""),
  isActive: z.boolean().default(true),
});

const router = Router();

router.get("/", async (_req, res) => ok(res, await service.listCategories()));
router.get("/all", verifyAdmin, async (_req, res) =>
  ok(res, await service.listCategories({ includeInactive: true })),
);
router.post("/", verifyAdmin, validate({ body }), async (req, res) =>
  ok(res, await service.createCategory(req.valid.body), { status: 201, message: "Category created." }),
);
router.put("/:id", verifyAdmin, validate({ params: idParams, body }), async (req, res) =>
  ok(res, await service.updateCategory(req.valid.params.id, req.valid.body), { message: "Category updated." }),
);
router.delete("/:id", verifyAdmin, validate({ params: idParams }), async (req, res) => {
  await service.deleteCategory(req.valid.params.id);
  ok(res, null, { message: "Category deleted." });
});

export default router;
