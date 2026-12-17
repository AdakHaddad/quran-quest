"use client"

import React from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Sparkles, BookMarked, RefreshCw, Award } from "lucide-react"
import type { UserDashboardData } from "@/lib/db"

interface HifzDashboardBarProps {
  dashboard: UserDashboardData
  isDailyHifzActive: boolean
  onStartDailyHifz: () => void
}

export function HifzDashboardBar({
  dashboard,
  isDailyHifzActive,
  onStartDailyHifz,
}: HifzDashboardBarProps) {
  const { user, stats, dailyQueue } = dashboard
  const dailyPct = Math.min(100, Math.round((user.dailyXp / Math.max(1, user.dailyGoal)) * 100))

  return (
    <div className="px-3 sm:px-4 mb-4 space-y-3">
      {/* Daily XP Goal + Smart Hifz CTA */}
      <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 space-y-1.5">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="text-gray-300 font-medium">
              Daily Goal: <span className="text-amber-400 font-bold">{user.dailyXp}</span> / {user.dailyGoal} XP
            </span>
            <span className="text-emerald-400 font-semibold">{dailyPct}%</span>
          </div>
          <Progress value={dailyPct} className="h-2 bg-slate-700" />
        </div>

        <Button
          onClick={onStartDailyHifz}
          className={`shrink-0 text-xs sm:text-sm font-semibold rounded-xl ${
            isDailyHifzActive
              ? "bg-amber-600 hover:bg-amber-700 text-white"
              : "bg-emerald-600 hover:bg-emerald-700 text-white"
          }`}
        >
          <Sparkles className="w-4 h-4 mr-1.5" />
          {isDailyHifzActive
            ? `Daily Hifz Active (${dailyQueue.length} items)`
            : `Start Daily Hifz (${stats.dueCount > 0 ? `${stats.dueCount} due` : `${dailyQueue.length} ready`})`}
        </Button>
      </div>

      {/* Hifz 3-Tier Memory Stats */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
        <div className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-2 sm:p-2.5">
          <div className="flex items-center justify-center gap-1 text-amber-400 text-xs font-semibold">
            <BookMarked className="w-3.5 h-3.5" />
            <span>Sabaq</span>
          </div>
          <p className="text-base sm:text-lg font-bold text-white mt-0.5">{stats.sabaqCount}</p>
          <p className="text-[10px] sm:text-xs text-gray-400">Learning</p>
        </div>

        <div className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-2 sm:p-2.5">
          <div className="flex items-center justify-center gap-1 text-blue-400 text-xs font-semibold">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sabqi</span>
          </div>
          <p className="text-base sm:text-lg font-bold text-white mt-0.5">{stats.sabqiCount}</p>
          <p className="text-[10px] sm:text-xs text-gray-400">Recent</p>
        </div>

        <div className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-2 sm:p-2.5">
          <div className="flex items-center justify-center gap-1 text-emerald-400 text-xs font-semibold">
            <Award className="w-3.5 h-3.5" />
            <span>Manzil</span>
          </div>
          <p className="text-base sm:text-lg font-bold text-white mt-0.5">{stats.manzilCount}</p>
          <p className="text-[10px] sm:text-xs text-gray-400">Long-term</p>
        </div>
      </div>
    </div>
  )
}
