import { Router } from "express";
import { z } from "zod";
import { verifyAdmin } from "../../middleware/auth.js";
import { publicFormLimiter } from "../../middleware/rateLimit.js";
import { validate } from "../../middleware/validate.js";
import { idParams, pageQuery, paginate } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import { ContactMessage, Subscriber } from "./message.model.js";

const email = z.email("Enter a valid email address.").max(150);
const contactBody = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  email,
  subject: z.string().trim().min(3, "Enter a subject.").max(120),
  message: z.string().trim().min(10, "Your message is too short.").max(2000),
});

const router = Router();

router.post("/contact", publicFormLimiter, validate({ body: contactBody }), async (req, res) => {
  await ContactMessage.create(req.valid.body);
  ok(res, null, { status: 201, message: "Message sent. We will reply by email." });
});
router.post("/newsletter", publicFormLimiter, validate({ body: z.object({ email }) }), async (req, res) => {
  const value = req.valid.body.email.toLowerCase();
  await Subscriber.updateOne({ email: value }, { $setOnInsert: { email: value } }, { upsert: true });
  ok(res, null, { status: 201, message: "You are on the list." });
});
router.get("/admin", verifyAdmin, validate({ query: z.object(pageQuery) }), async (req, res) => {
  const { items, meta } = await paginate(ContactMessage.find().sort({ createdAt: -1 }).lean(), {}, ContactMessage, req.valid.query);
  ok(res, items, { meta });
});
router.patch("/admin/:id/read", verifyAdmin, validate({ params: idParams }), async (req, res) => {
  await ContactMessage.updateOne({ _id: req.valid.params.id }, { isRead: true });
  ok(res, null, { message: "Marked as read." });
});

export default router;
