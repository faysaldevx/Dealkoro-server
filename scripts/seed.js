// Development data. Run it while the web app is running: accounts are created through the real
// Better Auth sign-up endpoint, so password hashing and session behaviour match production.
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { Category } from "../src/modules/categories/category.model.js";
import { Listing } from "../src/modules/listings/listing.model.js";
import { User } from "../src/modules/users/user.model.js";

if (env.isProduction) throw new Error("The seed script is for development only.");

const photo = (id) => `https://images.unsplash.com/photo-${id}?w=1200&h=900&fit=crop&fm=jpg&q=75`;

const accounts = [
  { name: "Bechedaw Admin", email: "admin@bechedaw.test", password: "Admin123", role: "admin" },
  { name: "Nusrat Jahan", email: "buyer@bechedaw.test", password: "Buyer123", role: "user", phone: "01712345678", address: "Dhanmondi, Dhaka" },
  {
    name: "Tanvir Ahmed", email: "seller@bechedaw.test", password: "Seller123", role: "seller", sellerStatus: "approved",
    businessName: "Tanvir Tech Corner", businessDescription: "Tested second-hand phones, laptops and gadgets from Mirpur.",
  },
  {
    name: "Farhana Islam", email: "seller2@bechedaw.test", password: "Seller123", role: "seller", sellerStatus: "approved",
    businessName: "Farhana Home & Style", businessDescription: "Furniture, appliances and fashion in good condition.",
  },
  { name: "Rakib Hasan", email: "pending@bechedaw.test", password: "Seller123", role: "seller", sellerStatus: "pending" },
];

const categories = [
  ["Electronics", "Phones, laptops, cameras and gadgets", "1511707171634-5f897ff02aa9"],
  ["Furniture", "Sofas, chairs and tables", "1555041469-a586c61ea9bc"],
  ["Vehicles", "Bicycles and motorbikes", "1485965120184-e220f721d03e"],
  ["Books", "Novels, business and study books", "1512820790803-83ca734da794"],
  ["Fashion", "Shoes, bags, jackets and watches", "1542291026-7eec264c27ff"],
  ["Home Appliances", "Fridges, washing machines and ovens", "1571175443880-49e1d25b2bc5"],
];

// title, category, condition, price, location, seller index, views, status, photos, description
const listings = [
  ["iPhone X 64GB, silver", "Electronics", "used", 24500, "Mirpur, Dhaka", 2, 184, "approved*", ["1511707171634-5f897ff02aa9", "1510557880182-3d4d3cba35a5"], "Used for two years with a cover and glass. Battery health is 81%. Face ID and both cameras work. Small scratch near the charging port. Charger included."],
  ["iPhone 11 Pro 256GB, space grey", "Electronics", "like-new", 52000, "Dhanmondi, Dhaka", 2, 231, "approved*", ["1592750475338-74b7b21085ab"], "Barely used and always kept in a case. Battery health is 90%. Comes with the original box and cable. No repairs."],
  ["Galaxy S21 with box", "Electronics", "used", 33500, "Agrabad, Chattogram", 2, 97, "approved", ["1610945265064-0e34e5519bbf"], "8GB RAM and 128GB storage. The screen is perfect and the back has light marks. Box included, charger not included."],
  ["MacBook Pro 13-inch", "Electronics", "refurbished", 78000, "Banani, Dhaka", 2, 156, "approved*", ["1517336714731-489689fd1ca8"], "Battery and keyboard replaced last month, then fully tested. 16GB memory and 512GB SSD. Runs cool and quiet. Seven days to check it at home."],
  ["Thin 15-inch laptop for study", "Electronics", "used", 36500, "Zindabazar, Sylhet", 2, 88, "approved", ["1496181133206-80ce9b88a853"], "Good for online classes, documents and light photo work. 8GB RAM and 256GB SSD. The battery lasts around four hours."],
  ["Sony mirrorless camera with two lenses", "Electronics", "used", 64000, "Khulna Sadar, Khulna", 2, 73, "approved", ["1516035069371-29a1b244cc32"], "Around 18,000 shots taken. Comes with two lenses, two batteries and a bag. The sensor was cleaned this year."],
  ["Wireless over-ear headphones", "Electronics", "like-new", 4200, "Uttara, Dhaka", 2, 142, "approved*", ["1505740420928-5e560c06d30e"], "Bought three months ago and used a few times. Clear sound and about 25 hours of battery. Cable and pouch included."],
  ["PlayStation 5 with controller", "Electronics", "used", 55000, "Gulshan, Dhaka", 2, 205, "approved", ["1606144042614-b2417e99c4e3"], "Disc edition with one controller and all cables. Kept in a clean room and never opened. Selling because I am moving abroad."],
  ["Smart TV 43-inch", "Electronics", "used", 27000, "Rajshahi Sadar, Rajshahi", 3, 61, "approved", ["1593359677879-a4bb92f829d1"], "Full HD smart TV with streaming apps, wall mount and remote. No dead pixels. Pick-up is easiest, delivery can be arranged."],
  ["Green velvet three-seat sofa", "Furniture", "like-new", 32000, "Bashundhara, Dhaka", 3, 167, "approved*", ["1555041469-a586c61ea9bc"], "One year old, from a home without pets or smokers. Solid wood legs and firm cushions. Measures 210 by 88 cm."],
  ["Yellow accent armchair", "Furniture", "used", 9500, "Mohammadpur, Dhaka", 3, 79, "approved", ["1586023492125-27b2c045efd7"], "Comfortable reading chair with a sturdy frame. Light fading on one arm, visible only up close."],
  ["White shell chair with wooden legs", "Furniture", "new", 3800, "Tongi, Gazipur", 3, 54, "approved", ["1505843490538-5133c6c7d0e1"], "Unused and still wrapped. I ordered one too many for my office. Easy to assemble with the tool included."],
  ["Single-speed city bicycle", "Vehicles", "used", 12500, "Rajshahi Sadar, Rajshahi", 3, 118, "approved*", ["1485965120184-e220f721d03e"], "Light steel frame with new tyres and brake pads. Good for daily campus rides. Fits riders from 165 to 180 cm."],
  ["Red sports motorbike", "Vehicles", "used", 385000, "Agrabad, Chattogram", 3, 246, "approved", ["1568772585407-9361f9bf3a87"], "One owner, 14,000 km, with papers up to date. Serviced every 2,000 km. You can inspect it with your own mechanic."],
  ["Startup and business book set", "Books", "used", 1800, "Nilkhet, Dhaka", 3, 45, "approved", ["1512820790803-83ca734da794"], "Eight popular business and design books. Some pages have pencil notes. Sold as a set only."],
  ["Milk and Honey, paperback", "Books", "like-new", 250, "Zindabazar, Sylhet", 3, 32, "approved", ["1544947950-fa07a98d237f"], "Read once. The cover and pages are clean, with no marks or folds."],
  ["Red running shoes, size 42", "Fashion", "like-new", 3600, "Uttara, Dhaka", 3, 133, "approved*", ["1542291026-7eec264c27ff"], "Worn twice indoors, then found they were half a size too small. Soles are clean. Box included."],
  ["Black leather biker jacket", "Fashion", "used", 5200, "Banani, Dhaka", 3, 69, "approved", ["1551028719-00167b16eac5"], "Real leather, size M, with a warm lining. All zips work. The leather has softened nicely with use."],
  ["Minimal white smart watch", "Fashion", "new", 2900, "Khulna Sadar, Khulna", 2, 58, "approved", ["1523275335684-37898b6baf30"], "Unopened gift. Step count, heart rate and notifications. Works with Android and iPhone."],
  ["Front-load washing machine, 7 kg", "Home Appliances", "used", 23500, "Mirpur, Dhaka", 3, 91, "approved", ["1626806787461-102c1bfaaea1"], "Three years old with every programme working. The drum was cleaned recently. Hoses included, bring two people to carry it."],
  ["Retro mint refrigerator", "Home Appliances", "refurbished", 34500, "Bashundhara, Dhaka", 3, 121, "approved", ["1571175443880-49e1d25b2bc5"], "Compressor replaced and tested for two weeks. Cools quickly and runs quietly. Seller warranty of three months."],
  ["Electric toaster oven", "Home Appliances", "used", 4800, "Narayanganj Sadar, Narayanganj", 3, 40, "approved", ["1574269909862-7e1d70bb8078"], "25-litre oven that toasts and bakes well. Tray and rack included. Slight discolouration inside from normal use."],
  ["Wooden-finish studio headphones", "Electronics", "used", 6900, "Dhanmondi, Dhaka", 2, 0, "pending", ["1585771724684-38269d6639fd"], "Warm sound and soft ear pads, replaced last year. The cable is detachable. Waiting for a new owner."],
  ["Single-seat lounge set for office", "Furniture", "used", 41000, "Gulshan, Dhaka", 3, 0, "pending", ["1538688525198-9b88f6f53126"], "Two chairs and a two-seat sofa from an office that closed. Dark fabric that hides marks. Sold together."],
];

async function ensureAccount({ password, ...fields }) {
  if (!(await User.exists({ email: fields.email }))) {
    const signUp = () => fetch(`${env.clientUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.clientUrl },
      body: JSON.stringify({ name: fields.name, email: fields.email, password, accountType: "buyer" }),
    });
    let res = await signUp();
    if (res.status === 429) {
      // Production builds of the web app limit sign-ups to a few every ten seconds.
      await new Promise((resolve) => setTimeout(resolve, 11000));
      res = await signUp();
    }
    if (!res.ok) throw new Error(`Sign-up failed for ${fields.email}: ${res.status} ${await res.text()}`);
  }
  return User.findOneAndUpdate({ email: fields.email }, fields, { returnDocument: "after" });
}

await connectDB();
const users = [];
for (const account of accounts) users.push(await ensureAccount(account));

const categoryIds = {};
for (const [name, description, image] of categories) {
  const doc = await Category.findOneAndUpdate(
    { name },
    { $setOnInsert: { name, description, image: photo(image) } },
    { upsert: true, returnDocument: "after" },
  );
  categoryIds[name] = doc._id;
}

let added = 0;
for (const [i, [title, category, condition, price, location, seller, views, status, photos, description]] of listings.entries()) {
  const sellerId = users[seller]._id;
  if (await Listing.exists({ title, sellerId })) continue;
  // Spread creation dates out so "newest" and the monthly charts have something to show.
  const createdAt = new Date(Date.now() - i * 6 * 864e5);
  await Listing.create({
    title, description, price, condition, location, sellerId, views, createdAt,
    categoryId: categoryIds[category],
    images: photos.map(photo),
    status: status.replace("*", ""),
    isFeatured: status.endsWith("*"),
  });
  added++;
}

console.log(`Seeded ${users.length} accounts, ${categories.length} categories, ${added} new listings into "${env.dbName}".`);
await mongoose.disconnect();
