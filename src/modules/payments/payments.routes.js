import { Router } from "express";
import { z } from "zod";
import { PAYMENT_STATUSES } from "../../config/constants.js";
import { verifyAdmin, verifyBuyer } from "../../middleware/auth.js";
import { checkoutLimiter } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { idParams, objectId, optional, pageQuery } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import * as service from "./payments.service.js";

const checkoutBody = z.object({
  listingId: objectId,
  shippingAddress: z.object({
    fullName: z.string().trim().min(2, "Enter the recipient's name.").max(80),
    phone: z.string().trim().regex(/^(\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladeshi mobile number."),
    address: z.string().trim().min(5, "Enter the full delivery address.").max(200),
    city: z.string().trim().min(2, "Enter a city or district.").max(60),
    note: z.string().trim().max(300).default(""),
  }),
});
const sessionBody = z.object({ sessionId: z.string().regex(/^cs_[A-Za-z0-9_]{10,200}$/, "Invalid checkout session.") });

const router = Router();

router.post("/checkout", verifyBuyer, checkoutLimiter, validate({ body: checkoutBody }), async (req, res) =>
  ok(res, await service.startCheckout(req.user, req.valid.body), { status: 201 }),
);
router.post("/verify", verifyBuyer, validate({ body: sessionBody }), async (req, res) =>
  ok(res, await service.verifySession(req.valid.body.sessionId, req.user)),
);
router.get("/orders/:id/status", verifyBuyer, validate({ params: idParams }), async (req, res) =>
  ok(res, await service.checkOrderPayment(req.valid.params.id, req.user)),
);
router.post("/orders/:id/retry", verifyBuyer, checkoutLimiter, validate({ params: idParams }), async (req, res) =>
  ok(res, await service.retryCheckout(req.valid.params.id, req.user)),
);
router.get(
  "/admin/transactions",
  verifyAdmin,
  validate({ query: z.object({ ...pageQuery, status: optional(z.enum(PAYMENT_STATUSES)) }) }),
  async (req, res) => {
    const { items, meta } = await service.listTransactions(req.valid.query);
    ok(res, items, { meta });
  },
);

export default router;
