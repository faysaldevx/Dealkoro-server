import { Router } from "express";
import { z } from "zod";
import { optionalAuth, verifyAdmin, verifyApprovedSeller } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams } from "../../utils/query.js";
import * as c from "./listings.controller.js";
import { browseQuery, listingBody, manageQuery } from "./listings.validation.js";

const byId = validate({ params: idParams });
const router = Router();

router.get("/", validate({ query: browseQuery }), c.browse);
router.get("/mine", verifyApprovedSeller, validate({ query: manageQuery }), c.mine);

router.get("/admin/all", verifyAdmin, validate({ query: manageQuery }), c.adminList);
router.patch(
  "/admin/:id/status",
  verifyAdmin,
  validate({ params: idParams, body: z.object({ status: z.enum(["approved", "rejected"]) }) }),
  c.adminModerate,
);
router.patch(
  "/admin/:id/featured",
  verifyAdmin,
  validate({ params: idParams, body: z.object({ isFeatured: z.boolean() }) }),
  c.adminFeature,
);
router.delete("/admin/:id", verifyAdmin, byId, c.adminRemove);

router.get("/:id", byId, optionalAuth, c.detail);
router.post("/:id/view", byId, c.view);
router.post("/", verifyApprovedSeller, validate({ body: listingBody }), c.create);
router.put("/:id", verifyApprovedSeller, validate({ params: idParams, body: listingBody }), c.update);
router.delete("/:id", verifyApprovedSeller, byId, c.remove);

export default router;
