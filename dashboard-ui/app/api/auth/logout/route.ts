// ============================================
// AUTH LOGOUT API
// ============================================

import { NextResponse } from "next/server";
import { logoutUser } from "@/lib/auth/session";

export async function POST() {
  try {
    await logoutUser();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[AUTH] Logout error:", err);
    return NextResponse.json(
      { error: "Logout failed" },
      { status: 500 }
    );
  }
}
