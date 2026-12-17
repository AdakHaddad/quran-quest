import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { createGuestUser, getUserBySessionToken, type UserProfile } from "./db"

export const SESSION_COOKIE_NAME = "hifz_session"

export async function getOrCreateRequestUser(): Promise<{
  user: UserProfile
  newToken?: string
}> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const existing = await getUserBySessionToken(token)
  if (existing) {
    return { user: existing }
  }
  const guest = await createGuestUser()
  return { user: guest.user, newToken: guest.token }
}

export function attachSessionCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
    secure: process.env.NODE_ENV === "production",
  })
  return res
}
