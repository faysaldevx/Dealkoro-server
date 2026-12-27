import { Router } from "express";
import multer from "multer";
import { verifyToken } from "../../middleware/auth.js";
import { uploadLimiter } from "../../middleware/rateLimit.js";
import { uploadImage } from "../../services/imageHost.js";
import { ApiError } from "../../utils/ApiError.js";
import { ok } from "../../utils/respond.js";

// Kept under Vercel's 4.5 MB request limit.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
const router = Router();

router.post("/image", verifyToken, uploadLimiter, upload.single("image"), async (req, res) => {
  if (!req.file) throw ApiError.badRequest("Choose an image to upload.");
  ok(res, { url: await uploadImage(req.file.buffer) }, { status: 201 });
});

export default router;
