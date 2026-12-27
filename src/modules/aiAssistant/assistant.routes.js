import { Router } from "express";
import { z } from "zod";
import { assistantLimiter } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { ok } from "../../utils/respond.js";
import { chat } from "./assistant.service.js";

const body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(1500) }))
    .min(1)
    .max(12)
    .refine((list) => list.at(-1).role === "user", "The last message must be from the user."),
});

const router = Router();
router.post("/chat", assistantLimiter, validate({ body }), async (req, res) => ok(res, await chat(req.valid.body.messages)));

export default router;
