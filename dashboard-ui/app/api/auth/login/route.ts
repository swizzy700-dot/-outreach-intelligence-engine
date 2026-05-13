import { NextRequest, NextResponse } from "next/server";
import { loginUser } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  try {
    console.log("[AUTH DEBUG] DEV MODE: bypassing authentication");

    const body = await req.json().catch(() => null);

    if (!body) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }

    const { username } = body;

    if (!username) {
      return NextResponse.json(
        { error: "Username required" },
        { status: 400 }
      );
    }

    // 🚨 DEV MODE: skip password validation completely
    console.log("[AUTH DEBUG] DEV MODE LOGIN FOR:", username);

    // Create session directly (no password check)
    await loginUser(username);

    console.log("[AUTH DEBUG] Session created (DEV MODE)");

    return NextResponse.json({
      success: true,
      authenticated: true,
      user: username,
      mode: "development-bypass",
    });

  } catch (err) {
    console.error("[AUTH] Login error:", err);

    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 500 }
    );
  }
}