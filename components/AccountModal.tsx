"use client"

import React, { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { User, LogOut, Heart, Target, X, Bell, BellOff } from "lucide-react"
import type { UserProfile } from "@/lib/db"

interface AccountModalProps {
  user: UserProfile
  onClose: () => void
  onAuthSuccess: (user: UserProfile) => void
  onUpdateSettings: (settings: {
    dailyGoal?: number
    refillHearts?: boolean
    reminderHour?: number
  }) => Promise<void>
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export function AccountModal({
  user,
  onClose,
  onAuthSuccess,
  onUpdateSettings,
}: AccountModalProps) {
  const [username, setUsername] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [pin, setPin] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null)
  const [pushStatus, setPushStatus] = useState<string | null>(null)
  const [reminderLocalHour, setReminderLocalHour] = useState<number>(() => {
    const offsetHours = -Math.round(new Date().getTimezoneOffset() / 60)
    return (user.reminderHour + offsetHours + 24) % 24
  })

  useEffect(() => {
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setPushEnabled(Boolean(data.enabled))
          setVapidPublicKey(data.vapidPublicKey || null)
        }
      })
      .catch(() => {})
  }, [])

  const localHourToUtc = (localHour: number) => {
    const offsetHours = -Math.round(new Date().getTimezoneOffset() / 60)
    return (localHour - offsetHours + 24) % 24
  }

  const handleToggleNotifications = async () => {
    setPushStatus(null)
    if (pushEnabled) {
      await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unsubscribe" }),
      })
      setPushEnabled(false)
      setPushStatus("Daily reminders turned off.")
      return
    }

    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setPushStatus("Push notifications are not supported in this browser.")
      return
    }

    const permission = await Notification.requestPermission()
    if (permission !== "granted") {
      setPushStatus("Notification permission was denied.")
      return
    }

    if (!vapidPublicKey) {
      setPushStatus("Permission granted! Set VAPID keys on the server to enable background push.")
      return
    }

    const reg = await navigator.serviceWorker.register("/sw.js")
    await navigator.serviceWorker.ready
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as unknown as BufferSource,
    })

    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "subscribe",
        subscription: sub.toJSON(),
        reminderHour: localHourToUtc(reminderLocalHour),
      }),
    })

    if (res.ok) {
      setPushEnabled(true)
      setPushStatus(`Daily reminder scheduled for ${String(reminderLocalHour).padStart(2, "0")}:00!`)
    } else {
      setPushStatus("Failed to save push subscription.")
    }
  }

  const isGuest = user.username.startsWith("guest_")

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          username,
          displayName: displayName || username,
          pin: pin || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || "Failed to sign in")
        return
      }
      onAuthSuccess(data.user)
      onClose()
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  const handleLogout = async () => {
    setSubmitting(true)
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      })
      const data = await res.json()
      if (res.ok && data.user) {
        onAuthSuccess(data.user)
        onClose()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-slate-800 border border-slate-700 rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">Hifz Profile</h2>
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

        {/* Current Stats */}
        <div className="bg-slate-900/70 rounded-xl p-4 space-y-2 border border-slate-700">
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Signed in as</span>
            <span className="font-semibold text-white">
              {user.displayName}{" "}
              <span className="text-xs text-emerald-400">(@{user.username})</span>
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Total XP</span>
            <span className="font-bold text-amber-400">{user.xp} XP</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Best Streak</span>
            <span className="font-bold text-orange-400">{user.longestStreak} days</span>
          </div>
        </div>

        {/* Daily Goal & Hearts */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-gray-300 flex items-center gap-1.5">
              <Target className="w-4 h-4 text-emerald-400" />
              Daily XP Goal
            </span>
            <div className="flex gap-1.5">
              {[20, 50, 100].map((goal) => (
                <Button
                  key={goal}
                  size="sm"
                  variant={user.dailyGoal === goal ? "default" : "outline"}
                  onClick={() => onUpdateSettings({ dailyGoal: goal })}
                  className={
                    user.dailyGoal === goal
                      ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                      : "bg-slate-700 border-slate-600 text-gray-200 hover:bg-slate-600"
                  }
                >
                  {goal}
                </Button>
              ))}
            </div>
          </div>

          {user.hearts < 5 && (
            <Button
              onClick={() => onUpdateSettings({ refillHearts: true })}
              className="w-full bg-rose-600 hover:bg-rose-700 text-white"
            >
              <Heart className="w-4 h-4 mr-2 fill-current" />
              Refill Hearts ({user.hearts}/5)
            </Button>
          )}

          {/* PWA Daily Push Notifications */}
          <div className="bg-slate-900/50 border border-slate-700 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-200 flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-emerald-400" />
                Daily Hifz Reminder
              </span>
              <select
                value={reminderLocalHour}
                onChange={async (e) => {
                  const localH = Number(e.target.value)
                  setReminderLocalHour(localH)
                  await onUpdateSettings({ reminderHour: localHourToUtc(localH) })
                }}
                className="bg-slate-700 border border-slate-600 text-white text-xs rounded-lg px-2 py-1"
              >
                {[5, 6, 7, 8, 12, 18, 20, 21].map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              onClick={handleToggleNotifications}
              variant={pushEnabled ? "outline" : "default"}
              className={
                pushEnabled
                  ? "w-full bg-slate-700 border-slate-600 text-gray-200 hover:bg-slate-600 text-xs"
                  : "w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
              }
            >
              {pushEnabled ? (
                <>
                  <BellOff className="w-3.5 h-3.5 mr-1.5" />
                  Disable Daily Push Notifications
                </>
              ) : (
                <>
                  <Bell className="w-3.5 h-3.5 mr-1.5" />
                  Enable Daily Push Notifications
                </>
              )}
            </Button>
            {pushStatus && <p className="text-xs text-emerald-400">{pushStatus}</p>}
          </div>
        </div>

        {/* Save / Switch Account */}
        {isGuest ? (
          <form onSubmit={handleAuth} className="space-y-3 pt-2 border-t border-slate-700">
            <p className="text-xs text-gray-300">
              Save your guest progress permanently or sign in to an existing account:
            </p>
            <Input
              placeholder="Username (e.g. ahmad)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="bg-slate-700 border-slate-600 text-white"
              required
            />
            <Input
              placeholder="Display Name (optional)"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="bg-slate-700 border-slate-600 text-white"
            />
            <Input
              type="password"
              placeholder="PIN (optional, recommended)"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="bg-slate-700 border-slate-600 text-white"
            />
            {error && <p className="text-xs text-red-400">{error}</p>}
            <Button
              type="submit"
              disabled={submitting || username.trim().length < 2}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {submitting ? "Saving..." : "Save Progress / Sign In"}
            </Button>
          </form>
        ) : (
          <div className="pt-2 border-t border-slate-700">
            <Button
              variant="outline"
              onClick={handleLogout}
              disabled={submitting}
              className="w-full bg-slate-700 border-slate-600 text-gray-200 hover:bg-slate-600"
            >
              <LogOut className="w-4 h-4 mr-2" />
              Switch Account (Sign Out)
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
