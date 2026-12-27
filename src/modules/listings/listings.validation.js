import { z } from "zod";
import { CONDITIONS, LISTING_STATUSES, MAX_PRICE, MIN_PRICE } from "../../config/constants.js";
import { objectId, optional, pageQuery } from "../../utils/query.js";

const IMAGE_HOSTS = ["i.ibb.co", "images.unsplash.com"];
const hostedImage = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && IMAGE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}, "Images must be uploaded through Bechedaw.");

export const listingBody = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters.").max(100),
  description: z.string().trim().min(20, "Description must be at least 20 characters.").max(3000),
  categoryId: objectId,
  condition: z.enum(CONDITIONS, "Choose a condition."),
  price: z
    .number("Enter a price.")
    .int("Price must be a whole number of taka.")
    .min(MIN_PRICE, `Price must be at least ৳${MIN_PRICE}.`)
    .max(MAX_PRICE, `Price cannot exceed ৳${MAX_PRICE.toLocaleString("en-US")}.`),
  location: z.string().trim().min(2, "Enter a location.").max(80),
  images: z.array(hostedImage).min(1, "Add at least one photo.").max(6, "You can add up to 6 photos."),
});

const filters = {
  ...pageQuery,
  search: optional(z.string().trim().max(100)),
  category: optional(objectId),
  condition: optional(z.enum(CONDITIONS)),
  location: optional(z.string().trim().max(80)),
  minPrice: optional(z.coerce.number().min(0)),
  maxPrice: optional(z.coerce.number().min(0)),
  sort: optional(z.enum(["newest", "price-asc", "price-desc", "popular"])),
};

export const browseQuery = z.object({
  ...filters,
  featured: optional(z.enum(["true"])),
  seller: optional(objectId),
});

export const manageQuery = z.object({ ...filters, status: optional(z.enum(LISTING_STATUSES)) });
