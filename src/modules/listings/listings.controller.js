import { ok } from "../../utils/respond.js";
import * as service from "./listings.service.js";

const paged = (res, { items, meta }) => ok(res, items, { meta });

export const browse = async (req, res) => paged(res, await service.browse(req.valid.query));

export const detail = async (req, res) => ok(res, await service.getListing(req.valid.params.id, req.user));

export const view = async (req, res) => {
  await service.recordView(req.valid.params.id);
  ok(res, null);
};

export const mine = async (req, res) => {
  const [{ items, meta }, sales] = await Promise.all([
    service.listMine(req.user._id, req.valid.query),
    service.salesByListing(req.user._id),
  ]);
  ok(res, items.map((item) => ({ ...item, sales: sales[item._id] ?? { revenue: 0, orders: 0 } })), { meta });
};

export const create = async (req, res) =>
  ok(res, await service.createListing(req.user._id, req.valid.body), {
    status: 201,
    message: "Listing submitted. It goes live once an admin approves it.",
  });

export const update = async (req, res) =>
  ok(res, await service.updateListing(req.valid.params.id, req.user._id, req.valid.body), {
    message: "Changes saved and sent for approval.",
  });

export const remove = async (req, res) => {
  await service.deleteListing(req.valid.params.id, req.user._id);
  ok(res, null, { message: "Listing deleted." });
};

export const adminList = async (req, res) => paged(res, await service.listAll(req.valid.query));

export const adminModerate = async (req, res) =>
  ok(res, await service.moderate(req.valid.params.id, req.valid.body.status), {
    message: `Listing ${req.valid.body.status}.`,
  });

export const adminFeature = async (req, res) =>
  ok(res, await service.setFeatured(req.valid.params.id, req.valid.body.isFeatured), {
    message: req.valid.body.isFeatured ? "Listing featured." : "Listing unfeatured.",
  });

export const adminRemove = async (req, res) => {
  await service.removeListing(req.valid.params.id);
  ok(res, null, { message: "Listing removed." });
};
