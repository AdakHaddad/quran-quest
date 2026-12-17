import { NextRequest, NextResponse } from "next/server"
import { attachSessionCookie, getOrCreateRequestUser } from "@/lib/auth-cookie"
import {
  getUserDashboard,
  recordAyahReview,
  setAyahMemorizedStatus,
  updateUserSettings,
} from "@/lib/db"
import type { ReviewQuality } from "@/lib/hifz-algorithm"

export async function GET(req: NextRequest) {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const surahParam = req.nextUrl.searchParams.get("surah")
    const surahNumber = surahParam ? Number(surahParam) : undefined
    const dashboard = await getUserDashboard(
      user.id,
      surahNumber && Number.isFinite(surahNumber) ? surahNumber : undefined
    )
    const res = NextResponse.json(dashboard)
    if (newToken) {
      attachSessionCookie(res, newToken)
    }
    return res
  } catch (err) {
    console.error("GET /api/progress error:", err)
    return NextResponse.json({ error: "Failed to load dashboard" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const body = await req.json()
    const action = body?.action as string | undefined

    if (action === "toggle-memorized") {
      const surahNumber = Number(body.surahNumber)
      const ayahNumber = Number(body.ayahNumber)
      const memorized = Boolean(body.memorized)
      if (!Number.isInteger(surahNumber) || !Number.isInteger(ayahNumber)) {
        return NextResponse.json({ error: "Invalid surah or ayah number" }, { status: 400 })
      }
      const ayahState = await setAyahMemorizedStatus({
        userId: user.id,
        surahNumber,
        ayahNumber,
        memorized,
      })
      const dashboard = await getUserDashboard(user.id, surahNumber)
      const res = NextResponse.json({ ayahState, dashboard })
      if (newToken) attachSessionCookie(res, newToken)
      return res
    }

    if (action === "settings") {
      const updatedUser = await updateUserSettings(user.id, {
        dailyGoal: body.dailyGoal ? Number(body.dailyGoal) : undefined,
        currentSurah: body.currentSurah ? Number(body.currentSurah) : undefined,
        refillHearts: Boolean(body.refillHearts),
        reminderHour: body.reminderHour !== undefined ? Number(body.reminderHour) : undefined,
      })
      const dashboard = await getUserDashboard(user.id, updatedUser.currentSurah)
      const res = NextResponse.json({ user: updatedUser, dashboard })
      if (newToken) attachSessionCookie(res, newToken)
      return res
    }

    // Default: record a quiz / SRS review
    const surahNumber = Number(body.surahNumber)
    const ayahNumber = Number(body.ayahNumber)
    const mode = String(body.mode || "fill-blank")
    const quality = Number(body.quality) as ReviewQuality

    if (
      !Number.isInteger(surahNumber) ||
      !Number.isInteger(ayahNumber) ||
      ![0, 1, 2, 3].includes(quality)
    ) {
      return NextResponse.json({ error: "Invalid review payload" }, { status: 400 })
    }

    const outcome = await recordAyahReview({
      userId: user.id,
      surahNumber,
      ayahNumber,
      mode,
      quality,
    })
    const dashboard = await getUserDashboard(user.id, surahNumber)

    const res = NextResponse.json({ ...outcome, dashboard })
    if (newToken) {
      attachSessionCookie(res, newToken)
    }
    return res
  } catch (err) {
    console.error("POST /api/progress error:", err)
    return NextResponse.json({ error: "Failed to save progress" }, { status: 500 })
  }
}
