import { NextRequest, NextResponse } from "next/server"
import { attachSessionCookie, getOrCreateRequestUser } from "@/lib/auth-cookie"
import {
  addFriendByInvite,
  getFriendsDashboard,
  getUserPushSubscriptions,
  removeFriend,
  removePushSubscription,
  respondToFriendRequest,
  sendFriendRequest,
} from "@/lib/db"
import { sendWebPush } from "@/lib/push"

export async function GET() {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const friendsData = await getFriendsDashboard(user.id)
    const res = NextResponse.json(friendsData)
    if (newToken) attachSessionCookie(res, newToken)
    return res
  } catch (err) {
    console.error("GET /api/friends error:", err)
    return NextResponse.json({ error: "Failed to load friends" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, newToken } = await getOrCreateRequestUser()
    const body = await req.json()
    const action = String(body?.action || "")

    let message = ""
    if (action === "send") {
      const result = await sendFriendRequest(user.id, String(body.username || ""))
      message =
        result.status === "accepted"
          ? "You are now friends!"
          : "Friend request sent!"
    } else if (action === "invite") {
      await addFriendByInvite(user.id, String(body.inviterId || ""))
      message = "Friend added via invite link!"
    } else if (action === "accept") {
      await respondToFriendRequest(user.id, String(body.requesterId || ""), true)
      message = "Friend request accepted!"
    } else if (action === "decline") {
      await respondToFriendRequest(user.id, String(body.requesterId || ""), false)
      message = "Friend request declined."
    } else if (action === "remove") {
      await removeFriend(user.id, String(body.friendId || ""))
      message = "Friend removed."
    } else if (action === "nudge") {
      const friendId = String(body.friendId || "")
      const subs = await getUserPushSubscriptions(friendId)
      if (subs.length === 0) {
        return NextResponse.json(
          { error: "This friend hasn't enabled daily notifications yet." },
          { status: 400 }
        )
      }
      let sent = 0
      for (const sub of subs) {
        const res = await sendWebPush(sub, {
          title: `${user.displayName} nudged you!`,
          body: "Time for your daily Sabqi & Sabaq review — keep your streak alive!",
          url: "/",
          tag: `nudge-${user.id}`,
        })
        if (res.ok) sent++
        if (res.gone) await removePushSubscription(friendId, sub.endpoint)
      }
      message = sent > 0 ? "Nudge sent!" : "Push notifications not configured on server."
    } else {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 })
    }

    const friendsData = await getFriendsDashboard(user.id)
    const res = NextResponse.json({ ...friendsData, message })
    if (newToken) attachSessionCookie(res, newToken)
    return res
  } catch (err) {
    const message = err instanceof Error ? err.message : "Friend action failed"
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
