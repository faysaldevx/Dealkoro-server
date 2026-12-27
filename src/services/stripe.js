import Stripe from "stripe";
import { env } from "../config/env.js";

export const stripe = new Stripe(env.stripeSecretKey, { timeout: 15000, maxNetworkRetries: 2 });

export const toMinorUnits = (amount) => Math.round(amount * 100);
