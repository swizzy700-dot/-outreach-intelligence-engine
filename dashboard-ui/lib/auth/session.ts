import { getIronSession, SessionOptions } from "iron-session";
import { cookies } from "next/headers";

export interface SessionData {
  isLoggedIn: boolean;
  username?: string;
}

export const sessionOptions: SessionOptions = {
  cookieName: "outreach-session",
  password:
    process.env.SESSION_SECRET ||
    "fallback-secret-min-32-chars-long!!",
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  },
};

// FIX: correct App Router handling
export async function getSession() {
  const cookieStore = await cookies();

  return getIronSession<SessionData>(cookieStore as any, sessionOptions);
}

export async function loginUser(username: string) {
  const session = await getSession();

  session.isLoggedIn = true;
  session.username = username;

  await session.save();
}

export async function logoutUser() {
  const session = await getSession();
  session.destroy();
}

export async function isAuthenticated() {
  const session = await getSession();
  return session.isLoggedIn === true;
}