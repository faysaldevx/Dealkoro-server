import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { SELLER_STATUSES } from "../../config/constants.js";
import { verifyAdmin, verifyBuyer } from "../../middleware/auth.js";
import { uploadLimiter } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { idParams, optional, pageQuery } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import * as service from "./sellerApplications.service.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
const applicationBody = z.object({
  businessName: z.string().trim().min(2, "Enter your business name.").max(80),
  businessDescription: z.string().trim().min(20, "Describe your business in at least 20 characters.").max(1000),
});

const router = Router();

router.post("/", verifyBuyer, uploadLimiter, upload.single("document"), validate({ body: applicationBody }), async (req, res) =>
  ok(res, await service.submit(req.user, req.valid.body, req.file), {
    status: 201,
    message: "Application submitted. We will notify you once it is reviewed.",
  }),
);
router.get("/mine", verifyBuyer, async (req, res) => ok(res, await service.latestFor(req.user._id)));

router.get(
  "/admin/all",
  verifyAdmin,
  validate({ query: z.object({ ...pageQuery, status: optional(z.enum(SELLER_STATUSES)) }) }),
  async (req, res) => {
    const { items, meta } = await service.listAll(req.valid.query);
    ok(res, items, { meta });
  },
);
router.get("/admin/:id/document", verifyAdmin, validate({ params: idParams }), async (req, res) => {
  const doc = await service.getDocument(req.valid.params.id);
  res.set({ "Content-Type": doc.contentType, "Cache-Control": "private, no-store", "Content-Disposition": "inline" });
  // Copy the bytes themselves. `.buffer` would expose the shared memory pool behind them.
  res.send(Buffer.from(doc.data));
});
router.patch(
  "/admin/:id",
  verifyAdmin,
  validate({ params: idParams, body: z.object({ approve: z.boolean() }) }),
  async (req, res) => {
    await service.decideApplication(req.valid.params.id, req.valid.body.approve, req.user._id);
    ok(res, null, { message: req.valid.body.approve ? "Seller approved." : "Application rejected." });
  },
);

export default router;
