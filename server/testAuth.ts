import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import session from "express-session";
import connectPg from "connect-pg-simple";
import createMemoryStore from "memorystore";
import { storage } from "./storage";

const isProduction = process.env.NODE_ENV === "production";

// Demo credentials - ONLY FOR DEMO/TESTING PURPOSES
const DEMO_USERNAME = "demo1234";
const DEMO_PASSWORD = "123456";

const DEMO_USER = {
  id: "demo-user-001",
  email: "demo@enerjee.app",
  firstName: "Demo",
  lastName: "User",
  profileImageUrl: "https://api.dicebear.com/7.x/avataaars/svg?seed=demo",
};

type DemoUser = typeof DEMO_USER;

// The signed-in user lives in the session and, after isAuthenticated, on the request.
declare module "express-session" {
  interface SessionData { user?: DemoUser }
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: DemoUser }
  }
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week

  // With a Postgres server, sessions live in its "sessions" table. With the embedded
  // database (no DATABASE_URL) they are kept in memory and reset when the server restarts.
  let sessionStore: session.Store;
  if (process.env.DATABASE_URL) {
    const PgStore = connectPg(session);
    sessionStore = new PgStore({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: false,
      ttl: sessionTtl / 1000, // connect-pg-simple takes seconds
      tableName: "sessions",
    });
  } else {
    const MemoryStore = createMemoryStore(session);
    sessionStore = new MemoryStore({ checkPeriod: 24 * 60 * 60 * 1000 });
  }

  let secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (isProduction) {
      throw new Error("SESSION_SECRET must be set in production (see .env.example).");
    }
    secret = crypto.randomBytes(32).toString("hex");
    console.warn("[auth] SESSION_SECRET is not set; using a random secret for this run.");
  }

  return session({
    secret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      // Browsers drop Secure cookies on plain http://localhost, so only require HTTPS in production.
      secure: isProduction,
      sameSite: "lax",
      maxAge: sessionTtl,
    },
  });
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());

  // Login endpoint - username/password authentication
  app.post("/api/login", async (req, res) => {
    try {
      const { username, password } = req.body;
      
      // Validate credentials
      if (username !== DEMO_USERNAME || password !== DEMO_PASSWORD) {
        return res.status(401).json({ message: "Invalid username or password" });
      }

      // Upsert user in database
      await storage.upsertUser({
        id: DEMO_USER.id,
        email: DEMO_USER.email,
        firstName: DEMO_USER.firstName,
        lastName: DEMO_USER.lastName,
        profileImageUrl: DEMO_USER.profileImageUrl,
      });

      // Store user in session
      req.session.user = DEMO_USER;
      
      res.json({ success: true, user: DEMO_USER });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ message: "Login failed" });
    }
  });

  // Get current user
  app.get("/api/auth/user", async (req, res) => {
    const sessionUser = req.session.user;
    
    if (!sessionUser) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    try {
      const user = await storage.getUser(sessionUser.id);
      res.json(user);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // Logout endpoint
  app.post("/api/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Logout failed" });
      }
      res.json({ success: true });
    });
  });

}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  const sessionUser = req.session.user;

  if (!sessionUser) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  // Attach user to request for downstream handlers
  req.user = sessionUser;
  next();
};
