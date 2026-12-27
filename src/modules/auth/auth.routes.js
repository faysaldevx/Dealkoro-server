import { Router } from "express";
import { z } from "zod";
import { verifyToken } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { ok } from "../../utils/respond.js";
import { updateProfile } from "../users/users.service.js";

// Sign-up, login and logout are handled by Better Auth in the Next.js app. This is the signed-in user's own record.
const profileBody = z
  .object({
    name: z.string().trim().min(2, "Enter your name.").max(80),
    profileImage: z.union([
      z.literal(""),
      z.url({ protocol: /^https$/, hostname: /^(i\.ibb\.co|images\.unsplash\.com|lh3\.googleusercontent\.com)$/ }),
    ]),
    phone: z.union([z.literal(""), z.string().trim().regex(/^(\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladeshi mobile number.")]),
    address: z.string().trim().max(200),
    businessName: z.string().trim().max(80),
    businessDescription: z.string().trim().max(1000),
  })
  .partial();

const own = ({ _id, name, email, profileImage, phone, address, role, sellerStatus, businessName, businessDescription, wishlist, createdAt }) => ({
  _id, name, email, profileImage, phone, address, role, sellerStatus, businessName, businessDescription, wishlist, createdAt,
});

const router = Router();
router.use(verifyToken);
router.get("/me", (req, res) => ok(res, own(req.user)));
router.patch("/me", validate({ body: profileBody }), async (req, res) =>
  ok(res, own(await updateProfile(req.user, req.valid.body)), { message: "Profile updated." }),
);

export default router;
