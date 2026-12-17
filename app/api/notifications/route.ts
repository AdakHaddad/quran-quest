import { NextRequest, NextResponse } from "next/server"
import { attachSessionCookie, getOrCreateRequestUser } from "@/lib/auth-cookie"
import {
  getDuePushSubscriptions,
  getUserPushSubscriptions,
  markPushNotified,
  removePushSubscription,
  savePushSubscription,
} from "@/lib/db"
import { getVapidPublicKey, isWebPushConfigured, sendWebPush } from "@/lib/push"

export async function GET(req: NextRequest) {
  // Cron trigger: /api/notifications?cron=1
  if (req.nextUrl.searchParams.get("cron") === "1") {
    const cronSecret = process.env.CRON_SECRET
    if (cronSecret) {
      const authHeader = req.headers.get("authorization")
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      }
    }

    if (!isWebPushConfigured()) {
      return NextResponse.json({ ok: true, sent: 0, reason: "VAPID keys not configured" })
    }

    const now = new Date()
    const currentUtcHour = now.getUTCHours()
    const todayStr = now.toISOString().slice(0, 10)
    const dueSubs = await getDuePushSubscriptions(currentUtcHour, todayStr)

    let sent = 0
    for (const sub of dueSubs) {
      const bodyText =
        sub.dueCount > 0
          ? `You have ${sub.dueCount} ayahs due for review today. Keep your ${sub.streakDays}-day streak going!`
          : `Time for your daily Quran memorization! Keep your ${sub.streakDays}-day streak going.`

      const res = await sendWebPush(sub, {
        title: `Assalamu Alaikum, ${sub.displayName}!`,
        body: bodyText,
        url: "/",
        tag: "hifz-daily-reminder",
      })
      if (res.ok) {
        sent++
        await markPushNotified(sub.endpoint, todayStr)
      } else if (res.gone) {
        await removePushSubscription(sub.userId, sub.endpoint)
      }
    }

    return NextResponse.json({ ok: true, checked: dueSubs.length, sent })
  }

  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const subs = await getUserPushSubscriptions(user.id)
    const res = NextResponse.json({
      enabled: subs.length > 0,
      reminderHour: user.reminderHour,
      vapidPublicKey: getVapidPublicKey(),
      pushSupportedOnServer: isWebPushConfigured(),
    })
    if (newToken) attachSessionCookie(res, newToken)
    return res
  } catch (err) {
    console.error("GET /api/notifications error:", err)
    return NextResponse.json({ error: "Failed to load notification settings" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const body = await req.json()
    const action = String(body?.action || "subscribe")

    if (action === "unsubscribe") {
      await removePushSubscription(user.id, body.endpoint ? String(body.endpoint) : undefined)
      const res = NextResponse.json({ enabled: false })
      if (newToken) attachSessionCookie(res, newToken)
      return res
    }

    const endpoint = String(body?.subscription?.endpoint || "")
    const p256dh = String(body?.subscription?.keys?.p256dh || "")
    const auth = String(body?.subscription?.keys?.auth || "")
    const reminderHour = Number(body?.reminderHour ?? user.reminderHour ?? 8)

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 })
    }

    await savePushSubscription({
      userId: user.id,
      endpoint,
      p256dh,
      auth,
      reminderHour: Math.min(23, Math.max(0, reminderHour)),
    })

    const res = NextResponse.json({ enabled: true, reminderHour })
    if (newToken) attachSessionCookie(res, newToken)
    return res
  } catch (err) {
    console.error("POST /api/notifications error:", err)
    return NextResponse.json({ error: "Failed to save notification subscription" }, { status: 500 })
  }
}
