import { inTransaction } from "../../config/db.js";
import { sniffType } from "../../services/imageHost.js";
import { ApiError } from "../../utils/ApiError.js";
import { paginate } from "../../utils/query.js";
import { Listing } from "../listings/listing.model.js";
import { notify } from "../notifications/notifications.service.js";
import { User } from "../users/user.model.js";
import { SellerApplication } from "./sellerApplication.model.js";

export async function submit(user, { businessName, businessDescription }, file) {
  if (user.role === "admin") throw ApiError.forbidden("Admins cannot apply to become sellers.");
  if (user.role === "seller" && user.sellerStatus === "approved") throw ApiError.conflict("You are already an approved seller.");
  if (!file) throw ApiError.badRequest("Upload your NID or business document.");
  const contentType = sniffType(file.buffer);
  if (!contentType) throw ApiError.badRequest("The document must be a JPG, PNG, WebP or PDF file.");
  if (await SellerApplication.exists({ userId: user._id, status: "pending" })) {
    throw ApiError.conflict("Your application is already under review.", "DUPLICATE");
  }

  const application = await SellerApplication.create({
    userId: user._id,
    businessName,
    businessDescription,
    nidOrDocument: { filename: file.originalname.slice(-100), contentType, data: file.buffer },
  });
  // A rejected seller account goes back in the queue; a buyer stays a buyer until approval.
  if (user.role === "seller") await User.updateOne({ _id: user._id }, { sellerStatus: "pending" });
  return latestFor(user._id, application._id);
}

export const latestFor = (userId) => SellerApplication.findOne({ userId }).sort({ createdAt: -1 }).lean();

export const listAll = (q) => {
  const filter = q.status ? { status: q.status } : {};
  return paginate(
    SellerApplication.find(filter)
      .sort({ createdAt: -1 })
      .populate("userId", "name email phone profileImage role sellerStatus")
      .populate("reviewedBy", "name")
      .lean(),
    filter,
    SellerApplication,
    q,
  );
};

export async function getDocument(id) {
  const application = await SellerApplication.findById(id).select("+nidOrDocument.data");
  if (!application?.nidOrDocument?.data) throw ApiError.notFound("Document");
  return application.nidOrDocument;
}

// Every path that approves or rejects a seller ends up here, so user, application and listings stay in step.
export async function decide(userId, approve, adminId) {
  await inTransaction(async (tx) => {
    const user = await User.findById(userId).session(tx);
    if (!user || user.role === "admin") throw ApiError.notFound("User");
    if (user.isBanned && approve) throw ApiError.conflict("Unban this user before approving them as a seller.");
    const application = await SellerApplication.findOne({ userId, status: "pending" }).session(tx);
    if (approve && user.role === "seller" && user.sellerStatus === "approved") {
      throw ApiError.conflict("This user is already an approved seller.");
    }
    if (!approve && user.role !== "seller" && !application) {
      throw ApiError.conflict("This user has no seller application to reject.");
    }

    const status = approve ? "approved" : "rejected";
    if (application) {
      Object.assign(application, { status, reviewedBy: adminId, reviewedAt: new Date() });
      await application.save({ session: tx });
    } else {
      // Keep an audit record for direct promotions and suspensions.
      await SellerApplication.create(
        [{ userId, businessName: user.businessName || user.name, status, reviewedBy: adminId, reviewedAt: new Date() }],
        { session: tx },
      );
    }

    const wasSuspension = !approve && user.sellerStatus === "approved";
    if (approve) {
      user.role = "seller";
      user.sellerStatus = "approved";
      user.businessName = application?.businessName || user.businessName || user.name;
      user.businessDescription = application?.businessDescription || user.businessDescription;
    } else if (user.role === "seller") {
      user.sellerStatus = "rejected";
    }
    await user.save({ session: tx });
    await Listing.updateMany({ sellerId: userId }, { sellerBlocked: !approve }, { session: tx });
    await notify(
      userId,
      approve
        ? {
            type: "seller_approved",
            title: "You are now a verified seller",
            message: "Your seller account is approved. Post your first listing.",
            link: "/dashboard/seller",
          }
        : {
            type: "seller_rejected",
            title: wasSuspension ? "Your seller account was suspended" : "Your seller application was not approved",
            message: "You can review your details and apply again.",
            link: "/become-a-seller",
          },
      tx,
    );
  });
}

export async function decideApplication(id, approve, adminId) {
  const application = await SellerApplication.findOne({ _id: id, status: "pending" });
  if (!application) throw ApiError.conflict("This application has already been reviewed.");
  await decide(application.userId, approve, adminId);
}
