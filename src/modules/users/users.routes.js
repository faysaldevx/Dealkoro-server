import { Router } from "express";
import { z } from "zod";
import { ROLES, SELLER_STATUSES } from "../../config/constants.js";
import { verifyAdmin } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams, optional, pageQuery } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import { decide } from "../sellerApplications/sellerApplications.service.js";
import * as service from "./users.service.js";

const router = Router();
router.use(verifyAdmin);

router.get(
  "/",
  validate({
    query: z.object({
      ...pageQuery,
      search: optional(z.string().trim().max(100)),
      role: optional(z.enum(ROLES)),
      sellerStatus: optional(z.enum(SELLER_STATUSES)),
      banned: optional(z.enum(["true", "false"])),
    }),
  }),
  async (req, res) => {
    const { items, meta } = await service.listUsers(req.valid.query);
    ok(res, items, { meta });
  },
);
router.get("/:id", validate({ params: idParams }), async (req, res) =>
  ok(res, await service.getUserDetails(req.valid.params.id)),
);
router.patch(
  "/:id/ban",
  validate({ params: idParams, body: z.object({ isBanned: z.boolean() }) }),
  async (req, res) => {
    await service.setBanned(req.valid.params.id, req.valid.body.isBanned);
    ok(res, null, { message: req.valid.body.isBanned ? "User banned." : "User unbanned." });
  },
);
// Promote a buyer, approve a pending seller, or suspend an approved one.
router.patch(
  "/:id/seller-status",
  validate({ params: idParams, body: z.object({ approve: z.boolean() }) }),
  async (req, res) => {
    await decide(req.valid.params.id, req.valid.body.approve, req.user._id);
    ok(res, null, { message: req.valid.body.approve ? "Seller approved." : "Seller access removed." });
  },
);

export default router;
