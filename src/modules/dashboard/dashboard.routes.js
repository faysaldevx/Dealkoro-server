import { Router } from "express";
import { verifyAdmin, verifyApprovedSeller, verifyBuyer } from "../../middleware/auth.js";
import { ok } from "../../utils/respond.js";
import * as service from "./dashboard.service.js";

const router = Router();
router.get("/admin", verifyAdmin, async (_req, res) => ok(res, await service.adminAnalytics()));
router.get("/seller", verifyApprovedSeller, async (req, res) => ok(res, await service.sellerAnalytics(req.user._id)));
router.get("/user", verifyBuyer, async (req, res) => ok(res, await service.buyerAnalytics(req.user)));

export default router;
