"use client"

import React, { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Users, UserPlus, Copy, Check, Trophy, Flame, BellRing, X, UserMinus } from "lucide-react"
import type { FriendsDashboardData, UserProfile } from "@/lib/db"

interface FriendsModalProps {
  user: UserProfile
  onClose: () => void
}

export function FriendsModal({ user, onClose }: FriendsModalProps) {
  const [data, setData] = useState<FriendsDashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [usernameInput, setUsernameInput] = useState("")
  const [copied, setCopied] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const loadFriends = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/friends")
      if (res.ok) {
        setData(await res.json())
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadFriends()
  }, [])

  const runAction = async (payload: Record<string, unknown>) => {
    setErrorMsg(null)
    setStatusMsg(null)
    const res = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const json = await res.json()
    if (!res.ok) {
      setErrorMsg(json.error || "Action failed")
      return
    }
    setData({
      friends: json.friends,
      incomingRequests: json.incomingRequests,
      outgoingRequests: json.outgoingRequests,
      leaderboard: json.leaderboard,
    })
    if (json.message) setStatusMsg(json.message)
  }

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/?addFriend=${user.id}`
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!usernameInput.trim()) return
    await runAction({ action: "send", username: usernameInput.trim() })
    setUsernameInput("")
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl">
        <div className="p-5 border-b border-slate-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">Friends & Leaderboard</h2>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Invite Link */}
          <div className="bg-slate-900/70 border border-slate-700 rounded-xl p-3.5 space-y-2">
            <p className="text-xs text-gray-300 font-medium">
              Invite a friend with a 1-tap link (works even for guests):
            </p>
            <div className="flex gap-2">
              <Button
                onClick={handleCopyInvite}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 mr-1.5" />
                    Invite Link Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 mr-1.5" />
                    Copy Friend Invite Link
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Add by @username */}
          <form onSubmit={handleSendRequest} className="flex gap-2">
            <Input
              placeholder="Add by @username..."
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              className="bg-slate-700 border-slate-600 text-white"
            />
            <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white shrink-0">
              <UserPlus className="w-4 h-4 mr-1.5" />
              Add
            </Button>
          </form>

          {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}
          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

          {loading ? (
            <p className="text-sm text-gray-400 text-center py-6">Loading friends...</p>
          ) : (
            <>
              {/* Incoming Requests */}
              {data && data.incomingRequests.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Pending Requests ({data.incomingRequests.length})
                  </h3>
                  {data.incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between bg-slate-700/60 rounded-xl p-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-white">{req.displayName}</p>
                        <p className="text-xs text-gray-400">@{req.username}</p>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => runAction({ action: "accept", requesterId: req.id })}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                        >
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => runAction({ action: "decline", requesterId: req.id })}
                          className="bg-slate-700 border-slate-600 text-gray-200 hover:bg-slate-600 text-xs"
                        >
                          Decline
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Weekly Leaderboard */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  Weekly Hifz Leaderboard
                </h3>

                {data && data.leaderboard.length > 0 ? (
                  <div className="space-y-2">
                    {data.leaderboard.map((entry, idx) => (
                      <div
                        key={entry.id}
                        className={`flex items-center justify-between rounded-xl p-3 border ${
                          entry.isSelf
                            ? "bg-emerald-950/40 border-emerald-500/40"
                            : "bg-slate-700/40 border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              idx === 0
                                ? "bg-amber-500 text-slate-900"
                                : idx === 1
                                  ? "bg-gray-300 text-slate-900"
                                  : idx === 2
                                    ? "bg-amber-700 text-white"
                                    : "bg-slate-700 text-gray-300"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {entry.displayName} {entry.isSelf && "(You)"}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-gray-400">
                              <span className="flex items-center gap-0.5 text-orange-400">
                                <Flame className="w-3 h-3" />
                                {entry.streakDays}d
                              </span>
                              <span>
                                Today: {entry.dailyXp}/{entry.dailyGoal} XP
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-bold text-amber-400">
                            {entry.weeklyXp} XP
                          </span>
                          {!entry.isSelf && (
                            <>
                              {entry.hasPush && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title="Send Hifz Nudge"
                                  onClick={() => runAction({ action: "nudge", friendId: entry.id })}
                                  className="bg-slate-700 border-slate-600 text-amber-300 hover:bg-slate-600 px-2"
                                >
                                  <BellRing className="w-3.5 h-3.5" />
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                title="Remove Friend"
                                onClick={() => runAction({ action: "remove", friendId: entry.id })}
                                className="bg-slate-700 border-slate-600 text-gray-400 hover:text-red-400 hover:bg-slate-600 px-2"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-4">
                    Add friends above to compare weekly XP and streaks!
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
