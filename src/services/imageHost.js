import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

const SIGNATURES = [
  { type: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", test: (b) => b.subarray(0, 4).toString("hex") === "89504e47" },
  {
    type: "image/webp",
    test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
  { type: "application/pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
];

// The client-supplied MIME type is not trustworthy; look at the bytes.
export const sniffType = (buffer) => SIGNATURES.find((s) => s.test(buffer))?.type ?? null;

export async function uploadImage(buffer) {
  if (!sniffType(buffer)?.startsWith("image/")) {
    throw ApiError.badRequest("Please upload a JPG, PNG or WebP image.");
  }
  if (!env.imgbbApiKey) {
    throw new ApiError(503, "UPLOADS_DISABLED", "Image uploads are not configured on this server.");
  }

  const form = new FormData();
  form.append("key", env.imgbbApiKey);
  form.append("image", buffer.toString("base64"));
  try {
    const response = await fetch("https://api.imgbb.com/1/upload", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json();
    if (!response.ok || !body?.data?.url) throw new Error(body?.error?.message || `HTTP ${response.status}`);
    return body.data.url;
  } catch (err) {
    console.error("Image upload failed:", err.message);
    throw ApiError.gateway("The image could not be uploaded. Please try again.");
  }
}
