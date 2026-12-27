import { Router } from "express";
import { verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { idParams } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import * as service from "./notifications.service.js";

const router = Router();
router.use(verifyToken);

router.get("/", async (req, res) => ok(res, await service.listNotifications(req.user._id)));
router.patch("/read-all", async (req, res) => {
  await service.markRead(req.user._id);
  ok(res, null);
});
router.patch("/:id/read", validate({ params: idParams }), async (req, res) => {
  await service.markRead(req.user._id, req.valid.params.id);
  ok(res, null);
});

export default router;
