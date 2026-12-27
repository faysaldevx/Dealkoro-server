import { ApiError } from "../../utils/ApiError.js";
import { Listing, PUBLIC_FILTER } from "../listings/listing.model.js";
import { Category } from "./category.model.js";

export const listCategories = ({ includeInactive = false } = {}) =>
  Category.aggregate([
    { $match: includeInactive ? {} : { isActive: true } },
    {
      $lookup: {
        from: Listing.collection.name,
        localField: "_id",
        foreignField: "categoryId",
        pipeline: [{ $match: includeInactive ? { isDeleted: false } : PUBLIC_FILTER }, { $count: "n" }],
        as: "counts",
      },
    },
    { $addFields: { listingCount: { $ifNull: [{ $first: "$counts.n" }, 0] } } },
    { $project: { counts: 0, __v: 0 } },
    { $sort: { listingCount: -1, name: 1 } },
  ]);

async function assertNameFree(name, exceptId) {
  const clash = await Category.findOne({ name }).collation({ locale: "en", strength: 2 });
  if (clash && !clash._id.equals(exceptId)) throw ApiError.conflict("A category with this name already exists.");
}

export async function createCategory(data) {
  await assertNameFree(data.name);
  return Category.create(data);
}

export async function updateCategory(id, data) {
  if (data.name) await assertNameFree(data.name, id);
  const category = await Category.findByIdAndUpdate(id, data, { returnDocument: "after" });
  if (!category) throw ApiError.notFound("Category");
  return category;
}

export async function deleteCategory(id) {
  // Soft-deleted listings count too: past orders still point at them.
  const used = await Listing.countDocuments({ categoryId: id });
  if (used) {
    throw ApiError.conflict(
      `${used} listing(s) use this category. Move them to another category or deactivate this one instead.`,
      "CATEGORY_IN_USE",
    );
  }
  const category = await Category.findByIdAndDelete(id);
  if (!category) throw ApiError.notFound("Category");
}
