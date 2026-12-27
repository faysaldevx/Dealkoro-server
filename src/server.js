import app from "./app.js";
import { env } from "./config/env.js";

// Vercel imports the app and handles listening itself.
if (!process.env.VERCEL) {
  app.listen(env.port, () => console.log(`Bechedaw API listening on port ${env.port}`));
}

export default app;
