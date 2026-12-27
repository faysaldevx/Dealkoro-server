import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { call, foreignKey, makeCategory, makeListing, makeSeller, makeUser, rawFetch, sign, teardown } from "./helpers.js";
import { Listing } from "../src/modules/listings/listing.model.js";
import { SellerApplication } from "../src/modules/sellerApplications/sellerApplication.model.js";
import { User } from "../src/modules/users/user.model.js";

let buyer, seller, pendingSeller, admin, category;
before(async () => {
  [buyer, seller, pendingSeller, admin, category] = await Promise.all([
    makeUser(), makeSeller(), makeSeller("pending"), makeUser({ role: "admin" }), makeCategory(),
  ]);
});
after(teardown);

const body = (extra = {}) => ({
  title: "Study table", description: "Solid wood table in good shape", categoryId: String(category._id), condition: "used",
  price: 2500, location: "Sylhet", images: ["https://i.ibb.co/a/b.jpg"], ...extra,
});

test("only correctly signed, unexpired tokens are accepted", async () => {
  assert.equal((await call("GET", "/auth/me")).status, 401);
  assert.equal((await call("GET", "/auth/me", { token: "garbage" })).status, 401);
  assert.equal((await call("GET", "/auth/me", { token: await sign(admin._id, { key: foreignKey }) })).status, 401);
  assert.equal((await call("GET", "/auth/me", { token: await sign(admin._id, { expires: "-1m" }) })).status, 401);
  assert.equal((await call("GET", "/auth/me", { as: buyer })).data.email, buyer.email);
});

test("a role claim inside the token is ignored", async () => {
  const token = await sign(buyer._id, { claims: { role: "admin" } });
  assert.equal((await call("GET", "/dashboard/admin", { token })).status, 403);
});

test("profile updates cannot change role, status or email", async () => {
  await call("PATCH", "/auth/me", { as: buyer, body: { name: "New Name", role: "admin", sellerStatus: "approved", email: "x@y.z" } });
  const fresh = await User.findById(buyer._id);
  assert.deepEqual([fresh.name, fresh.role, fresh.sellerStatus, fresh.email], ["New Name", "user", null, buyer.email]);
});

test("only approved sellers can list, and listings start pending", async () => {
  assert.equal((await call("POST", "/listings", { as: buyer, body: body() })).status, 403);
  assert.equal((await call("POST", "/listings", { as: pendingSeller, body: body() })).error.code, "SELLER_NOT_APPROVED");
  assert.equal((await call("GET", "/listings/mine", { as: pendingSeller })).status, 403);
  const created = await call("POST", "/listings", { as: seller, body: body({ status: "approved", isFeatured: true }) });
  assert.equal(created.status, 201);
  assert.equal(created.data.status, "pending");
  assert.equal(created.data.isFeatured, false);
  assert.equal((await call("GET", `/listings/${created.data._id}`)).status, 404);
  assert.equal((await call("GET", `/listings/${created.data._id}`, { as: seller })).status, 200);
});

test("listing input is validated", async () => {
  for (const bad of [{ price: -5 }, { price: "10" }, { images: [] }, { images: ["https://evil.test/a.png"] }, { title: "ab" }]) {
    assert.equal((await call("POST", "/listings", { as: seller, body: body(bad) })).status, 400, JSON.stringify(bad));
  }
});

test("sellers cannot touch each other's listings", async () => {
  const listing = await makeListing(seller, category);
  const other = await makeSeller();
  assert.equal((await call("PUT", `/listings/${listing._id}`, { as: other, body: body() })).status, 404);
  assert.equal((await call("DELETE", `/listings/${listing._id}`, { as: other })).status, 404);
  assert.equal((await call("DELETE", `/listings/${listing._id}`, { as: seller })).status, 200);
  assert.equal((await Listing.findById(listing._id)).isDeleted, true);
});

test("admin endpoints reject everyone else", async () => {
  const paths = ["/dashboard/admin", "/users", "/listings/admin/all", "/orders/admin/all", "/payments/admin/transactions",
    "/reviews/admin/all", "/seller-applications/admin/all", "/categories/all", "/messages/admin"];
  for (const path of paths) {
    assert.equal((await call("GET", path)).status, 401, path);
    assert.equal((await call("GET", path, { as: seller })).status, 403, path);
    assert.equal((await call("GET", path, { as: admin })).status, 200, path);
  }
});

test("search, filters, sorting and pagination run in the database", async () => {
  const cat = await makeCategory();
  await Promise.all([
    makeListing(seller, cat, { title: "iPhone 11 black", price: 28000, location: "Mirpur, Dhaka", views: 5 }),
    makeListing(seller, cat, { title: "iPhone 13", price: 60000, condition: "like-new", location: "Dhaka", views: 9 }),
    makeListing(seller, cat, { title: "Galaxy A52", description: "Not an iphone, but a great phone", price: 20000, location: "Khulna" }),
    makeListing(seller, cat, { title: "iPhone hidden", status: "pending" }),
  ]);
  const titles = async (qs) => (await call("GET", `/listings?category=${cat._id}&${qs}`)).data.map((l) => l.title);
  assert.deepEqual(await titles("search=iphone&sort=price-asc"), ["Galaxy A52", "iPhone 11 black", "iPhone 13"]);
  assert.deepEqual(await titles("search=iphone&maxPrice=30000&location=dhaka"), ["iPhone 11 black"]);
  assert.deepEqual(await titles("condition=like-new"), ["iPhone 13"]);
  assert.deepEqual(await titles("sort=popular&limit=1"), ["iPhone 13"]);
  assert.deepEqual(await titles("search=.*"), []);
  const { meta } = await call("GET", `/listings?category=${cat._id}&limit=2&page=2`);
  assert.deepEqual(meta, { page: 2, limit: 2, total: 3, totalPages: 2 });
});

test("a used category cannot be deleted", async () => {
  const cat = await makeCategory();
  const listing = await makeListing(seller, cat);
  assert.equal((await call("DELETE", `/categories/${cat._id}`, { as: admin })).error.code, "CATEGORY_IN_USE");
  await Listing.deleteOne({ _id: listing._id });
  assert.equal((await call("DELETE", `/categories/${cat._id}`, { as: admin })).status, 200);
});

test("approval promotes a buyer; rejection leaves them a buyer", async () => {
  const [a, b] = await Promise.all([makeUser(), makeUser()]);
  const [appA, appB] = await Promise.all([a, b].map((u) => SellerApplication.create({ userId: u._id, businessName: "Shop" })));
  await call("PATCH", `/seller-applications/admin/${appA._id}`, { as: admin, body: { approve: true } });
  await call("PATCH", `/seller-applications/admin/${appB._id}`, { as: admin, body: { approve: false } });
  const [ua, ub] = await Promise.all([User.findById(a._id), User.findById(b._id)]);
  assert.deepEqual([ua.role, ua.sellerStatus, ua.businessName], ["seller", "approved", "Shop"]);
  assert.deepEqual([ub.role, ub.sellerStatus], ["user", null]);
  assert.equal((await call("GET", "/seller-applications/mine", { as: b })).data.status, "rejected");
  assert.equal((await call("PATCH", `/seller-applications/admin/${appA._id}`, { as: admin, body: { approve: false } })).status, 409);
});

test("banning blocks the account and hides its listings", async () => {
  const s = await makeSeller();
  const listing = await makeListing(s, category);
  await call("PATCH", `/users/${s._id}/ban`, { as: admin, body: { isBanned: true } });
  assert.equal((await call("GET", "/auth/me", { as: s })).error.code, "ACCOUNT_BANNED");
  assert.equal((await call("GET", `/listings/${listing._id}`)).status, 404);
  await call("PATCH", `/users/${s._id}/ban`, { as: admin, body: { isBanned: false } });
  assert.equal((await call("GET", `/listings/${listing._id}`)).status, 200);
  assert.equal((await call("PATCH", `/users/${admin._id}/ban`, { as: admin, body: { isBanned: true } })).status, 409);
});

test("wishlist ignores duplicates and refuses unavailable items", async () => {
  const live = await makeListing(seller, category);
  const hidden = await makeListing(seller, category, { status: "pending" });
  await call("PUT", `/wishlist/${live._id}`, { as: buyer });
  await call("PUT", `/wishlist/${live._id}`, { as: buyer });
  assert.equal((await call("PUT", `/wishlist/${hidden._id}`, { as: buyer })).status, 404);
  assert.equal((await call("GET", "/wishlist", { as: buyer })).data.length, 1);
  assert.equal((await call("GET", "/dashboard/user", { as: buyer })).data.totals.wishlistCount, 1);
});

test("identity documents are returned byte for byte, to admins only", async () => {
  const data = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  const applicant = await makeUser();
  const { _id } = await SellerApplication.create({
    userId: applicant._id, businessName: "Shop", nidOrDocument: { filename: "nid.jpg", contentType: "image/jpeg", data },
  });
  const path = `/seller-applications/admin/${_id}/document`;
  const res = await rawFetch(path, admin);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);
  assert.equal((await rawFetch(path, applicant)).status, 403);
  const listed = await call("GET", "/seller-applications/admin/all", { as: admin });
  assert.ok(!JSON.stringify(listed.data).includes('"data"'));
});
