import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import {
  attachSessionCookie,
  getOrCreateRequestUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-cookie"
import { createGuestUser, deleteSession, registerOrLoginUser } from "@/lib/db"

export async function GET() {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const res = NextResponse.json({ user })
    if (newToken) {
      attachSessionCookie(res, newToken)
    }
    return res
  } catch (err) {
    console.error("GET /api/auth error:", err)
    return NextResponse.json({ error: "Failed to load user session" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const action = body?.action as string

    if (action === "logout") {
      const cookieStore = await cookies()
      const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
      if (token) {
        await deleteSession(token)
      }
      const guest = await createGuestUser()
      const res = NextResponse.json({ user: guest.user })
      attachSessionCookie(res, guest.token)
      return res
    }

    const username = String(body?.username || "").trim()
    const displayName = body?.displayName ? String(body.displayName) : undefined
    const pin = body?.pin ? String(body.pin) : undefined

    const { user: currentUser } = await getOrCreateRequestUser()
    const result = await registerOrLoginUser({
      username,
      displayName,
      pin,
      upgradeGuestUserId: currentUser.username.startsWith("guest_") ? currentUser.id : undefined,
    })

    const res = NextResponse.json({ user: result.user, created: result.created })
    attachSessionCookie(res, result.token)
    return res
  } catch (err) {
    const message = err instanceof Error ? err.message : "Authentication failed"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
