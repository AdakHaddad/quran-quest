"use client"

import React, { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Crown,
  Star,
  BookOpen,
  Play,
  Sparkles,
  Check,
  Search,
  AlertCircle,
} from "lucide-react"
import { getSurahByNumber, type SurahInfo } from "@/lib/surah-data"
import type { SurahMasterySummary } from "@/lib/db"

export type LessonModeChoice =
  | "smart-lesson"
  | "fill-blank"
  | "tap-hear"
  | "what-next"
  | "reorder"
  | "full-surah"

interface HifzRoadmapProps {
  surahMastery: Record<number, SurahMasterySummary>
  selectedSurahNumber: number
  onStartSurahLesson: (surah: SurahInfo, mode: LessonModeChoice) => void
  onOpenAllSurahs: () => void
}

interface RoadmapUnit {
  id: number
  title: string
  subtitle: string
  color: "emerald" | "sky" | "amber" | "violet"
  surahNumbers: number[]
}

const HIFZ_UNITS: RoadmapUnit[] = [
  {
    id: 1,
    title: "Unit 1: Essential Short Surahs",
    subtitle: "Al-Fatihah & foundational daily surahs",
    color: "emerald",
    surahNumbers: [1, 112, 113, 114, 108, 103, 110],
  },
  {
    id: 2,
    title: "Unit 2: Daily Prayer Surahs",
    subtitle: "Short Meccan & Medinan surahs for Salah",
    color: "sky",
    surahNumbers: [109, 107, 106, 105, 104, 102, 101],
  },
  {
    id: 3,
    title: "Unit 3: Juz 'Amma Milestones",
    subtitle: "Build momentum with medium-length surahs",
    color: "amber",
    surahNumbers: [97, 96, 95, 94, 93, 87, 78],
  },
  {
    id: 4,
    title: "Unit 4: Beloved Long Surahs",
    subtitle: "Deep Hifz mastery — Al-Mulk, Ar-Rahman & more",
    color: "violet",
    surahNumbers: [67, 55, 36, 18, 2],
  },
]

const UNIT_STYLES: Record<
  RoadmapUnit["color"],
  { banner: string; nodeActive: string; nodeRing: string; text: string }
> = {
  emerald: {
    banner: "bg-emerald-600 border-emerald-700",
    nodeActive: "bg-emerald-500 border-emerald-700 hover:bg-emerald-400",
    nodeRing: "ring-emerald-400/40",
    text: "text-emerald-100",
  },
  sky: {
    banner: "bg-sky-600 border-sky-700",
    nodeActive: "bg-sky-500 border-sky-700 hover:bg-sky-400",
    nodeRing: "ring-sky-400/40",
    text: "text-sky-100",
  },
  amber: {
    banner: "bg-amber-600 border-amber-700",
    nodeActive: "bg-amber-500 border-amber-700 hover:bg-amber-400",
    nodeRing: "ring-amber-400/40",
    text: "text-amber-100",
  },
  violet: {
    banner: "bg-violet-600 border-violet-700",
    nodeActive: "bg-violet-500 border-violet-700 hover:bg-violet-400",
    nodeRing: "ring-violet-400/40",
    text: "text-violet-100",
  },
}

// Duolingo-style horizontal winding offsets in px
const ZIGZAG_OFFSETS = [0, -42, -62, -42, 0, 42, 62, 42]

export function HifzRoadmap({
  surahMastery,
  selectedSurahNumber,
  onStartSurahLesson,
  onOpenAllSurahs,
}: HifzRoadmapProps) {
  const [activePopoverSurah, setActivePopoverSurah] = useState<number | null>(
    selectedSurahNumber
  )

  // Determine the "next recommended" surah if user hasn't started or finished one
  const allOrderedSurahs = HIFZ_UNITS.flatMap((u) => u.surahNumbers)
  const firstIncompleteSurah =
    allOrderedSurahs.find((num) => {
      const m = surahMastery[num]
      const info = getSurahByNumber(num)
      if (!info) return false
      return !m || m.memorizedAyahs < info.numberOfAyahs
    }) ?? 1

  return (
    <div className="max-w-xl mx-auto px-3 sm:px-4 pb-16 space-y-8">
      {HIFZ_UNITS.map((unit) => {
        const style = UNIT_STYLES[unit.color]
        return (
          <section key={unit.id} className="space-y-6">
            {/* Unit Banner */}
            <div
              className={`${style.banner} border-b-4 rounded-2xl p-4 sm:p-5 text-white shadow-lg`}
            >
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                {unit.title}
              </h2>
              <p className={`text-xs sm:text-sm ${style.text} mt-0.5`}>
                {unit.subtitle}
              </p>
            </div>

            {/* Winding Stepping-Stone Nodes */}
            <div className="flex flex-col items-center space-y-5 py-2">
              {unit.surahNumbers.map((surahNum, idx) => {
                const surah = getSurahByNumber(surahNum)
                if (!surah) return null

                const mastery = surahMastery[surahNum]
                const memorized = mastery?.memorizedAyahs ?? 0
                const total = surah.numberOfAyahs
                const isCompleted = memorized >= total
                const isStarted = (mastery?.startedAyahs ?? 0) > 0
                const hasDue = (mastery?.dueAyahs ?? 0) > 0
                const isCurrent = surahNum === firstIncompleteSurah
                const isPopoverOpen = activePopoverSurah === surahNum

                const offsetX = ZIGZAG_OFFSETS[idx % ZIGZAG_OFFSETS.length]
                const pct = Math.round((memorized / Math.max(1, total)) * 100)

                return (
                  <div
                    key={surahNum}
                    className="relative flex flex-col items-center"
                    style={{ transform: `translateX(${offsetX}px)` }}
                  >
                    {/* Floating START / CONTINUE pill */}
                    {isCurrent && (
                      <div className="mb-2 animate-bounce bg-slate-900 border-2 border-emerald-400 text-emerald-300 text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-xl shadow-md">
                        {isStarted ? "Continue" : "Start"}
                      </div>
                    )}

                    {/* Circular 3D Node Button */}
                    <button
                      type="button"
                      onClick={() =>
                        setActivePopoverSurah(isPopoverOpen ? null : surahNum)
                      }
                      className={`relative w-18 h-18 sm:w-20 sm:h-20 rounded-full border-b-[5px] flex flex-col items-center justify-center transition-all duration-150 active:border-b-0 active:translate-y-1 shadow-xl ${
                        isCompleted
                          ? "bg-amber-400 border-amber-600 text-slate-900 hover:bg-amber-300"
                          : isCurrent || isStarted
                            ? `${style.nodeActive} text-white ring-4 ${style.nodeRing}`
                            : "bg-slate-700 border-slate-900 text-gray-300 hover:bg-slate-600"
                      }`}
                    >
                      {isCompleted ? (
                        <Crown className="w-7 h-7 fill-current" />
                      ) : isCurrent ? (
                        <Star className="w-7 h-7 fill-current" />
                      ) : isStarted ? (
                        <Check className="w-6 h-6 stroke-[3]" />
                      ) : (
                        <BookOpen className="w-6 h-6" />
                      )}
                      <span className="text-[10px] font-bold mt-0.5">
                        {surah.number}
                      </span>

                      {/* Due for Sabqi/Manzil review badge */}
                      {hasDue && (
                        <span
                          title={`${mastery.dueAyahs} ayahs due for review`}
                          className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-rose-500 border-2 border-slate-900 text-white text-[10px] font-bold flex items-center justify-center shadow"
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>

                    {/* Surah Label below node */}
                    <div className="mt-1.5 text-center">
                      <p className="text-xs sm:text-sm font-bold text-white leading-tight">
                        {surah.englishName}
                      </p>
                      <p className="text-[11px] text-gray-400">
                        {memorized}/{total} ayahs
                        {isStarted ? ` • ${pct}%` : ""}
                      </p>
                    </div>

                    {/* Duolingo-style Action Popover */}
                    {isPopoverOpen && (
                      <div
                        className="mt-3 w-72 sm:w-80 bg-slate-800 border-2 border-slate-600 rounded-2xl p-4 shadow-2xl z-20 space-y-3"
                        style={{ transform: `translateX(${-offsetX}px)` }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-base font-bold text-white">
                              {surah.number}. {surah.englishName}
                            </p>
                            <p className="text-xs text-gray-400">
                              {surah.englishNameTranslation} • {surah.numberOfAyahs} verses
                            </p>
                          </div>
                          <span className="text-lg font-bold text-emerald-400" dir="rtl">
                            {surah.name}
                          </span>
                        </div>

                        <div className="space-y-2">
                          <Button
                            onClick={() => onStartSurahLesson(surah, "smart-lesson")}
                            className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold border-b-4 border-emerald-700 active:border-b-0 rounded-xl h-11"
                          >
                            <Play className="w-4 h-4 mr-1.5 fill-current" />
                            Start Lesson (+XP)
                          </Button>

                          <Button
                            variant="outline"
                            onClick={() => onStartSurahLesson(surah, "full-surah")}
                            className="w-full bg-slate-700 hover:bg-slate-600 border-slate-600 text-white rounded-xl h-9 text-xs font-semibold"
                          >
                            <Sparkles className="w-3.5 h-3.5 mr-1.5 text-amber-400" />
                            Full Surah Study (Learn / Test)
                          </Button>
                        </div>

                        <div className="pt-2 border-t border-slate-700">
                          <p className="text-[11px] text-gray-400 mb-1.5">
                            Or practice a specific skill:
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                ["fill-blank", "Fill Blank"],
                                ["tap-hear", "Tap Hear"],
                                ["what-next", "What Next"],
                                ["reorder", "Reorder"],
                              ] as const
                            ).map(([modeKey, label]) => (
                              <Button
                                key={modeKey}
                                size="sm"
                                variant="outline"
                                onClick={() => onStartSurahLesson(surah, modeKey)}
                                className="bg-slate-900/60 border-slate-700 text-gray-200 hover:bg-slate-700 text-xs h-8"
                              >
                                {label}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}

      {/* Browse All 114 Surahs CTA */}
      <div className="pt-4 text-center">
        <Button
          onClick={onOpenAllSurahs}
          variant="outline"
          className="bg-slate-800 border-2 border-slate-600 hover:bg-slate-700 text-white rounded-2xl px-6 py-5 text-sm font-bold"
        >
          <Search className="w-4 h-4 mr-2 text-emerald-400" />
          Browse All 114 Surahs
        </Button>
      </div>
    </div>
  )
}
