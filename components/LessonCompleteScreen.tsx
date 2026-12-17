"use client"

import React from "react"
import { Button } from "@/components/ui/button"
import { Trophy, Zap, Flame, Target, ArrowRight } from "lucide-react"

interface LessonCompleteScreenProps {
  surahName: string
  xpEarned: number
  correctCount: number
  totalCount: number
  streakDays: number
  onBackToPath: () => void
  onPracticeAgain: () => void
}

export function LessonCompleteScreen({
  surahName,
  xpEarned,
  correctCount,
  totalCount,
  streakDays,
  onBackToPath,
  onPracticeAgain,
}: LessonCompleteScreenProps) {
  const accuracy =
    totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 100

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-800/90 border-2 border-slate-700 rounded-3xl p-6 sm:p-8 text-center space-y-6 shadow-2xl">
        <div className="w-20 h-20 rounded-full bg-amber-400/20 border-2 border-amber-400 flex items-center justify-center mx-auto">
          <Trophy className="w-10 h-10 text-amber-400" />
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            Lesson Complete!
          </h1>
          <p className="text-sm text-gray-300">
            MashaAllah! You completed your{" "}
            <span className="text-emerald-400 font-semibold">{surahName}</span>{" "}
            session.
          </p>
        </div>

        {/* 3 Duolingo Stat Cards */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-slate-900/70 border border-amber-500/40 rounded-2xl p-3">
            <div className="flex items-center justify-center gap-1 text-amber-400 text-xs font-bold uppercase">
              <Zap className="w-3.5 h-3.5 fill-current" />
              XP
            </div>
            <p className="text-xl font-extrabold text-white mt-1">+{xpEarned}</p>
          </div>

          <div className="bg-slate-900/70 border border-emerald-500/40 rounded-2xl p-3">
            <div className="flex items-center justify-center gap-1 text-emerald-400 text-xs font-bold uppercase">
              <Target className="w-3.5 h-3.5" />
              Accuracy
            </div>
            <p className="text-xl font-extrabold text-white mt-1">{accuracy}%</p>
          </div>

          <div className="bg-slate-900/70 border border-orange-500/40 rounded-2xl p-3">
            <div className="flex items-center justify-center gap-1 text-orange-400 text-xs font-bold uppercase">
              <Flame className="w-3.5 h-3.5 fill-current" />
              Streak
            </div>
            <p className="text-xl font-extrabold text-white mt-1">{streakDays}d</p>
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <Button
            onClick={onBackToPath}
            className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold border-b-4 border-emerald-700 active:border-b-0 rounded-2xl h-12 text-base"
          >
            Continue to Roadmap
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
          <Button
            variant="outline"
            onClick={onPracticeAgain}
            className="w-full bg-slate-700 hover:bg-slate-600 border-slate-600 text-white rounded-2xl h-11 text-sm font-semibold"
          >
            Practice Again
          </Button>
        </div>
      </div>
    </div>
  )
}
