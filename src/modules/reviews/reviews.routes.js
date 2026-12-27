import { Router } from "express";
import { z } from "zod";
import { verifyAdmin, verifyBuyer } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams, objectId, optional, pageQuery } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import * as service from "./reviews.service.js";

const paging = z.object(pageQuery);
const ratingFilter = paging.extend({ rating: optional(z.coerce.number().int().min(1).max(5)) });
const reviewBody = z.object({
  orderId: objectId,
  rating: z.number("Choose a rating.").int().min(1, "Choose a rating.").max(5),
  comment: z.string().trim().min(5, "Write a few words about your experience.").max(1000),
});
const paged = (res, { items, meta }) => ok(res, items, { meta });

const router = Router();

// Real reviews shown as testimonials on the homepage.
router.get("/recent", async (_req, res) => paged(res, await service.listFor({ rating: { $gte: 4 } }, { page: 1, limit: 3 })));
router.get("/seller/:id", validate({ params: idParams, query: paging }), async (req, res) =>
  paged(res, await service.listFor({ sellerId: req.valid.params.id }, req.valid.query)),
);
router.get("/mine", verifyBuyer, validate({ query: paging }), async (req, res) =>
  paged(res, await service.listFor({ reviewerId: req.user._id }, req.valid.query)),
);
router.post("/", verifyBuyer, validate({ body: reviewBody }), async (req, res) =>
  ok(res, await service.createReview(req.user._id, req.valid.body), { status: 201, message: "Thanks for your review." }),
);
router.get("/admin/all", verifyAdmin, validate({ query: ratingFilter }), async (req, res) =>
  paged(res, await service.listFor(req.valid.query.rating ? { rating: req.valid.query.rating } : {}, req.valid.query)),
);
router.delete("/admin/:id", verifyAdmin, validate({ params: idParams }), async (req, res) => {
  await service.deleteReview(req.valid.params.id);
  ok(res, null, { message: "Review removed." });
});

export default router;
