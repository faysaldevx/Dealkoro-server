import { Router } from "express";
import { verifyBuyer } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { ApiError } from "../../utils/ApiError.js";
import { idParams } from "../../utils/query.js";
import { ok } from "../../utils/respond.js";
import { Listing, PUBLIC_FILTER } from "../listings/listing.model.js";
import { toPublic } from "../listings/listings.service.js";
import { PUBLIC_SELLER_FIELDS, User } from "../users/user.model.js";

const router = Router();
router.use(verifyBuyer);

router.get("/", async (req, res) => {
  const items = await Listing.find({ _id: { $in: req.user.wishlist }, isDeleted: false, sellerBlocked: { $ne: true } })
    .populate("categoryId", "name")
    .populate("sellerId", PUBLIC_SELLER_FIELDS)
    .lean();
  ok(res, items.map(toPublic));
});

router.put("/:id", validate({ params: idParams }), async (req, res) => {
  const { id } = req.valid.params;
  const listing = await Listing.findOne({ _id: id, ...PUBLIC_FILTER });
  if (!listing) throw ApiError.notFound("Listing");
  if (listing.sellerId.equals(req.user._id)) throw ApiError.conflict("This is your own listing.");
  await User.updateOne({ _id: req.user._id }, { $addToSet: { wishlist: listing._id } });
  ok(res, null, { message: "Saved to your wishlist." });
});

router.delete("/:id", validate({ params: idParams }), async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $pull: { wishlist: req.valid.params.id } });
  ok(res, null, { message: "Removed from your wishlist." });
});

export default router;
