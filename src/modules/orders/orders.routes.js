import { Router } from "express";
import { z } from "zod";
import { ORDER_PAYMENT_STATUSES, ORDER_STATUSES } from "../../config/constants.js";
import { verifyAdmin, verifyApprovedSeller, verifyBuyer, verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams, optional, pageQuery } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import { cancelOrder } from "../payments/payments.service.js";
import * as service from "./orders.service.js";

const byId = validate({ params: idParams });
const listQuery = z.object({ ...pageQuery, status: optional(z.enum(ORDER_STATUSES)) });
const adminQuery = listQuery.extend({
  paymentStatus: optional(z.enum(ORDER_PAYMENT_STATUSES)),
  search: optional(z.string().trim().max(100)),
  from: optional(z.iso.date()),
  to: optional(z.iso.date()),
  refund: optional(z.enum(["requested"])),
});
const paged = (res, { items, meta }) => ok(res, items, { meta });

const router = Router();

router.get("/mine", verifyBuyer, validate({ query: listQuery }), async (req, res) =>
  paged(res, await service.listPurchases(req.user._id, req.valid.query)),
);
router.get("/sales", verifyApprovedSeller, validate({ query: listQuery }), async (req, res) =>
  paged(res, await service.listSales(req.user._id, req.valid.query)),
);
router.get("/admin/all", verifyAdmin, validate({ query: adminQuery }), async (req, res) =>
  paged(res, await service.listAll(req.valid.query)),
);
router.post(
  "/admin/:id/refund",
  verifyAdmin,
  validate({ params: idParams, body: z.object({ approve: z.boolean() }) }),
  async (req, res) => {
    await service.resolveRefund(req.valid.params.id, req.valid.body.approve);
    ok(res, null, { message: req.valid.body.approve ? "Refund issued." : "Refund request declined." });
  },
);

router.get("/:id", verifyToken, byId, async (req, res) => ok(res, await service.getOrder(req.valid.params.id, req.user)));
router.patch("/:id/ship", verifyApprovedSeller, byId, async (req, res) =>
  ok(res, await service.markShipped(req.valid.params.id, req.user._id), { message: "Order marked as shipped." }),
);
router.patch("/:id/deliver", verifyBuyer, byId, async (req, res) =>
  ok(res, await service.markDelivered(req.valid.params.id, req.user._id), { message: "Order marked as delivered." }),
);
router.patch("/:id/sale-delivered", verifyApprovedSeller, byId, async (req, res) =>
  ok(res, await service.markSaleDelivered(req.valid.params.id, req.user._id), { message: "Order marked as delivered." }),
);
router.post("/:id/cancel", verifyBuyer, byId, async (req, res) =>
  ok(res, await cancelOrder(req.valid.params.id, req.user), { message: "Order cancelled." }),
);
router.post(
  "/:id/refund-request",
  verifyBuyer,
  validate({
    params: idParams,
    body: z.object({ reason: z.string().trim().min(10, "Tell us a little more about the problem.").max(500) }),
  }),
  async (req, res) =>
    ok(res, await service.requestRefund(req.valid.params.id, req.user._id, req.valid.body.reason), {
      message: "Refund requested. An admin will review it.",
    }),
);

export default router;
