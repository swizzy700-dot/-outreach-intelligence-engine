import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  // 🚨 DEV MODE: allow everything through
  return request.nextUrl.pathname.startsWith("/api/campaign") ? NextResponse.rewrite(new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, "http://localhost:4000")) : NextResponse.next();
}

// Keep config harmless (optional, but safe to leave)
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
