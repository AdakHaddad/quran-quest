"use client"

import type React from "react"
import { useState, useRef, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Card } from "@/components/ui/card"
import { Play, Flame, Lightbulb, Volume2, RotateCcw, BookOpen, Search, Heart, Zap, User, Users, X, CheckCircle2, XCircle } from "lucide-react"
import { quranAPI, type QuizData } from "@/lib/quran-api"
import { SURAHS, type SurahInfo } from "@/lib/surah-data"
import { AccountModal } from "@/components/AccountModal"
import { FriendsModal } from "@/components/FriendsModal"
import { HifzDashboardBar } from "@/components/HifzDashboardBar"
import { HifzRoadmap, type LessonModeChoice } from "@/components/HifzRoadmap"
import { LessonCompleteScreen } from "@/components/LessonCompleteScreen"
import type { UserDashboardData } from "@/lib/db"
import { qualityFromQuizResult } from "@/lib/hifz-algorithm"

type QuizMode = "smart-lesson" | "daily-hifz" | "fill-blank" | "tap-hear" | "what-next" | "reorder" | "full-surah"
type AppView = "path" | "lesson" | "complete"

export default function QuranMemorizationApp() {

  // App state
  const [view, setView] = useState<AppView>("path")
  const [currentMode, setCurrentMode] = useState<QuizMode>("smart-lesson")
  const [selectedSurah, setSelectedSurah] = useState<SurahInfo>(SURAHS[0]) // Default to Al-Fatiha
  const [currentQuizIndex, setCurrentQuizIndex] = useState(0)
  const [quizData, setQuizData] = useState<QuizData[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fullSurahMode, setFullSurahMode] = useState(false) // Toggle for full surah vs 10 questions
  const [lessonStats, setLessonStats] = useState<{ xp: number; correct: number }>({
    xp: 0,
    correct: 0,
  })
  
  // Quiz state
  const [streak, setStreak] = useState(0)
  const [progress, setProgress] = useState(0)
  const [selectedAnswers, setSelectedAnswers] = useState<string[]>([])
  const [userInput, setUserInput] = useState("")
  const [draggedWords, setDraggedWords] = useState<string[]>([])
  const [showHint, setShowHint] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [showAnswer, setShowAnswer] = useState(false)
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null)
  const [lastReviewFeedback, setLastReviewFeedback] = useState<{
    xpEarned: number
    strengthAfter: number
    tier: string
  } | null>(null)

  // Database & Hifz SRS state
  const [dashboard, setDashboard] = useState<UserDashboardData | null>(null)
  const [showAccountModal, setShowAccountModal] = useState(false)
  const [showFriendsModal, setShowFriendsModal] = useState(false)
  
  // Full Surah mode state
  const [memorizedVerses, setMemorizedVerses] = useState<Set<number>>(new Set())
  const [currentVerseIndex, setCurrentVerseIndex] = useState(0)
  const [showTranslation, setShowTranslation] = useState(true)
  const [memorizationMode, setMemorizationMode] = useState<'learn' | 'test' | 'review'>('learn')
  
  // UI state
  const [showSurahList, setShowSurahList] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  
  const audioRef = useRef<HTMLAudioElement>(null)

  const currentQuiz = quizData[currentQuizIndex]
  const activeMode: Exclude<QuizMode, "daily-hifz" | "smart-lesson"> =
    currentMode === "daily-hifz" || currentMode === "smart-lesson"
      ? (currentQuiz?.itemMode ?? "fill-blank")
      : currentMode

  // Load user dashboard & Hifz progress from SQLite DB
  const fetchDashboard = useCallback(async (surahNum: number): Promise<UserDashboardData | null> => {
    try {
      const res = await fetch(`/api/progress?surah=${surahNum}`)
      if (!res.ok) return null
      const data = (await res.json()) as UserDashboardData
      setDashboard(data)
      setStreak(data.user.streakDays)
      // Hydrate memorized verses for full-surah mode
      const memorizedIndices = new Set<number>()
      Object.values(data.ayahStatesForCurrentSurah).forEach((st) => {
        if (st.repetitions >= 1 || st.mastered) {
          memorizedIndices.add(st.ayahNumber - 1)
        }
      })
      setMemorizedVerses(memorizedIndices)
      return data
    } catch (err) {
      console.error("Failed to fetch dashboard:", err)
      return null
    }
  }, [])

  // Define loadQuizData function first
  const loadQuizData = useCallback(
    async (overrideSurah?: SurahInfo, overrideMode?: QuizMode) => {
      const targetSurah = overrideSurah ?? selectedSurah
      const targetMode = overrideMode ?? currentMode
      if (!targetSurah) return

      setLoading(true)
      setError(null)

      try {
        const dash = await fetchDashboard(targetSurah.number)
        if (targetMode === "daily-hifz") {
          const queue = dash?.dailyQueue ?? []
          const data = await quranAPI.generateDailyHifzQuiz(queue)
          setQuizData(data)
        } else if (targetMode === "smart-lesson") {
          const data = await quranAPI.generateSmartLessonForSurah(
            targetSurah.number,
            dash?.ayahStatesForCurrentSurah ?? {}
          )
          setQuizData(data)
        } else {
          const data = await quranAPI.generateQuizData(
            targetSurah.number,
            targetMode,
            fullSurahMode
          )
          setQuizData(data)
        }
        setCurrentQuizIndex(0)
        setCurrentVerseIndex(0)
        setProgress(0)
        setLessonStats({ xp: 0, correct: 0 })
      } catch (err) {
        setError("Failed to load quiz data. Please try again.")
        console.error(err)
      } finally {
        setLoading(false)
      }
    },
    [selectedSurah, currentMode, fullSurahMode, fetchDashboard]
  )

  const handleStartLesson = async (surah: SurahInfo, mode: LessonModeChoice | "daily-hifz") => {
    setSelectedSurah(surah)
    setCurrentMode(mode)
    setView("lesson")
    await loadQuizData(surah, mode)
  }

  // Register PWA Service Worker & handle ?addFriend= invite link
  useEffect(() => {
    if (typeof window === "undefined") return
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {})
    }
    const params = new URLSearchParams(window.location.search)
    const inviterId = params.get("addFriend")
    if (inviterId) {
      fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invite", inviterId }),
      })
        .then((r) => {
          if (r.ok) setShowFriendsModal(true)
        })
        .catch(() => {})
        .finally(() => {
          params.delete("addFriend")
          const next = params.toString()
          const cleanUrl = next ? `${window.location.pathname}?${next}` : window.location.pathname
          window.history.replaceState({}, "", cleanUrl)
        })
    }
  }, [])

  // Initial dashboard load for the Roadmap
  useEffect(() => {
    fetchDashboard(selectedSurah.number)
  }, [fetchDashboard, selectedSurah.number])

  // Reset quiz state when changing quiz
  useEffect(() => {
    resetQuizState()
  }, [currentQuizIndex])

  // Initialize drag and drop for reorder mode
  useEffect(() => {
    if (activeMode === "reorder" && currentQuiz?.words) {
      setDraggedWords([...currentQuiz.words].sort(() => Math.random() - 0.5))
    }
  }, [activeMode, currentQuiz])

  // Update page title dynamically based on selected surah and mode
  useEffect(() => {
    const updatePageTitle = () => {
      let title = 'Quran Memorization App'
      
      if (selectedSurah) {
        title = `${selectedSurah.englishName} (${selectedSurah.name}) - ${title}`
      }
      
      if (currentMode === 'full-surah') {
        title = `Full Surah Mode - ${title}`
      } else if (fullSurahMode) {
        title = `Full Surah Quiz - ${title}`
      }
      
      document.title = title
      
      // Update meta description
      const metaDescription = document.querySelector('meta[name="description"]')
      if (metaDescription && selectedSurah) {
        const description = `Learn and memorize Surah ${selectedSurah.englishName} (${selectedSurah.englishNameTranslation}) - ${selectedSurah.numberOfAyahs} verses. Interactive Quran memorization with audio and multiple quiz modes.`
        metaDescription.setAttribute('content', description)
      }
      
      // Update canonical URL
      const canonicalLink = document.querySelector('link[rel="canonical"]')
      if (canonicalLink && selectedSurah) {
        const url = `https://hifzo.netlify.app/?surah=${selectedSurah.number}&mode=${currentMode}`
        canonicalLink.setAttribute('href', url)
      }
    }
    
    updatePageTitle()
  }, [selectedSurah, currentMode, fullSurahMode])

  const resetQuizState = () => {
    setSelectedAnswers([])
    setUserInput("")
    setDraggedWords([])
    setShowHint(false)
    setShowAnswer(false)
    setIsCorrect(null)
    setLastReviewFeedback(null)
  }

  const playAudio = () => {
    if (!currentQuiz?.audio) return
    
    setIsPlaying(true)
    if (audioRef.current) {
      audioRef.current.src = currentQuiz.audio
      audioRef.current.play()
        .then(() => {
          setTimeout(() => setIsPlaying(false), 3000) // Approximate duration
        })
        .catch(() => setIsPlaying(false))
    }
  }

  const handleWordSelect = (word: string) => {
    if (activeMode === "tap-hear") {
      setSelectedAnswers((prev) => [...prev, word])
    }
  }

  const handleDragStart = (e: React.DragEvent, word: string, index: number) => {
    e.dataTransfer.setData("text/plain", word)
    e.dataTransfer.setData("index", index.toString())
  }

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault()
    const draggedWord = e.dataTransfer.getData("text/plain")
    const draggedIndex = Number.parseInt(e.dataTransfer.getData("index"))

    const newWords = [...draggedWords]
    newWords.splice(draggedIndex, 1)
    newWords.splice(targetIndex, 0, draggedWord)
    setDraggedWords(newWords)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const checkAnswer = async () => {
    if (!currentQuiz) return

    let correct = false

    switch (activeMode) {
      case "fill-blank":
        correct = selectedAnswers[0] === currentQuiz.correctAnswer
        break
      case "tap-hear":
        const correctOrder = currentQuiz.arabic.split(' ')
        correct = selectedAnswers.length === correctOrder.length && 
          selectedAnswers.every((word, index) => word === correctOrder[index])
        break
      case "what-next":
        correct = selectedAnswers[0] === currentQuiz.correctAnswer
        break
      case "reorder":
        const originalOrder = currentQuiz.words?.join(' ')
        const userOrder = draggedWords.join(' ')
        correct = originalOrder === userOrder
        break
      case "full-surah":
        if (memorizationMode === 'test') {
          // Simple text comparison for full surah test mode
          const normalizedInput = userInput.trim().replace(/\s+/g, ' ')
          const normalizedCorrect = currentQuiz.arabic.trim().replace(/\s+/g, ' ')
          correct = normalizedInput === normalizedCorrect
        }
        break
    }

    setIsCorrect(correct)
    setShowAnswer(true)

    const newProgress = ((currentQuizIndex + 1) / Math.max(1, quizData.length)) * 100
    setProgress(Math.min(newProgress, 100))

    // Persist review to SQLite via Hifz-SRS algorithm
    try {
      const targetAyah =
        activeMode === "full-surah"
          ? (quizData[currentVerseIndex]?.ayahNumber ?? currentQuiz.ayahNumber)
          : currentQuiz.ayahNumber
      const quality = qualityFromQuizResult(correct, showHint)
      const res = await fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          surahNumber: currentQuiz.surahNumber,
          ayahNumber: targetAyah,
          mode: activeMode,
          quality,
        }),
      })
      if (res.ok) {
        const data = await res.json()
        const earned = data.xpEarned ?? 0
        setLessonStats((prev) => ({
          xp: prev.xp + earned,
          correct: prev.correct + (correct ? 1 : 0),
        }))
        if (data.dashboard) {
          setDashboard(data.dashboard)
          setStreak(data.dashboard.user.streakDays)
        }
        setLastReviewFeedback({
          xpEarned: earned,
          strengthAfter: data.strengthAfter ?? 0,
          tier: data.ayahState?.tier ?? "sabaq",
        })
      }
    } catch (err) {
      console.error("Failed to record progress:", err)
    }
  }

  const nextQuestion = () => {
    if (currentQuizIndex < quizData.length - 1) {
      setCurrentQuizIndex(currentQuizIndex + 1)
    } else {
      setView("complete")
    }
  }

  const filteredSurahs = SURAHS.filter((surah: SurahInfo) => 
    surah.name.includes(searchTerm) || 
    surah.englishName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    surah.englishNameTranslation.toLowerCase().includes(searchTerm.toLowerCase())
  )

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-emerald-500 mx-auto mb-4"></div>
          <p className="text-xl">Loading {selectedSurah.englishName}...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-center">
        <div className="text-center">
          <p className="text-xl text-red-400 mb-4">{error}</p>
          <Button onClick={() => loadQuizData()} className="bg-emerald-600 hover:bg-emerald-700">
            Try Again
          </Button>
        </div>
      </div>
    )
  }

  const renderQuizContent = () => {
    if (!currentQuiz) return null

    const srsBanner =
      currentMode === "daily-hifz" && currentQuiz.tier ? (
        <div className="flex items-center justify-center gap-2 mb-4 flex-wrap">
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide ${
              currentQuiz.tier === "manzil"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : currentQuiz.tier === "sabqi"
                  ? "bg-blue-500/20 text-blue-300 border border-blue-500/40"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
            }`}
          >
            {currentQuiz.tier}
          </span>
          <span className="text-xs text-gray-400">
            {currentQuiz.surahName} • Ayah {currentQuiz.ayahNumber}
          </span>
          {typeof currentQuiz.strength === "number" && currentQuiz.strength > 0 && (
            <span className="text-xs text-emerald-400">Strength {currentQuiz.strength}%</span>
          )}
        </div>
      ) : null

    const feedbackBadge = lastReviewFeedback ? (
      <p className="text-xs sm:text-sm text-amber-300 mt-1.5 font-medium">
        +{lastReviewFeedback.xpEarned} XP • {lastReviewFeedback.tier.toUpperCase()} • Strength{" "}
        {lastReviewFeedback.strengthAfter}%
      </p>
    ) : null

    switch (activeMode) {
      case "fill-blank":
        return (
          <div className="space-y-6 sm:space-y-8">
            <div className="text-center">
              {srsBanner}
              <p className="text-2xl sm:text-3xl md:text-4xl font-bold text-white mb-3 sm:mb-4 leading-relaxed px-2" dir="rtl">
                {currentQuiz.arabic}
              </p>
              <p className="text-gray-300 text-base sm:text-lg px-2">{currentQuiz.translation}</p>
              <p className="text-emerald-400 text-xs sm:text-sm mt-2">
                {currentQuiz.surahName || selectedSurah.englishName} - Ayah {currentQuiz.ayahNumber}
              </p>
            </div>
            {showAnswer && (
              <div className="text-center p-3 sm:p-4 rounded-lg bg-slate-700 mx-2 sm:mx-0">
                <p className={`text-base sm:text-lg font-semibold ${isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                  {isCorrect ? '✓ Correct!' : '✗ Incorrect'}
                </p>
                {feedbackBadge}
                {!isCorrect && (
                  <p className="text-gray-300 mt-2 text-sm sm:text-base" dir="rtl">{currentQuiz.correctAnswer}</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 px-2 sm:px-0">
              {currentQuiz.options?.map((option, index) => (
                <Button
                  key={index}
                  variant={selectedAnswers.includes(option) ? "default" : "outline"}
                  className={`h-12 sm:h-16 text-lg sm:text-2xl font-bold border-slate-600 rounded-xl sm:rounded-2xl transition-all duration-200 ${
                    selectedAnswers.includes(option)
                      ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500'
                      : 'bg-slate-700 hover:bg-slate-600 text-white'
                  }`}
                  onClick={() => setSelectedAnswers([option])}
                  dir="rtl"
                  disabled={showAnswer}
                >
                  {option}
                </Button>
              ))}
            </div>
          </div>
        )

      case "tap-hear":
        return (
          <div className="space-y-6 sm:space-y-8">
            <div className="text-center">
              {srsBanner}
              <Button
                onClick={playAudio}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-emerald-600 hover:bg-emerald-700 mb-4 sm:mb-6"
                disabled={isPlaying}
              >
                {isPlaying ? <Volume2 className="w-6 h-6 sm:w-8 sm:h-8 animate-pulse" /> : <Play className="w-6 h-6 sm:w-8 sm:h-8 ml-1" />}
              </Button>
              <p className="text-gray-300 text-base sm:text-lg px-2">Tap the words you hear in order</p>
              <p className="text-emerald-400 text-xs sm:text-sm mt-2">
                {currentQuiz.surahName || selectedSurah.englishName} - Ayah {currentQuiz.ayahNumber}
              </p>
            </div>

            <div className="bg-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 min-h-[60px] sm:min-h-[80px] flex flex-wrap gap-2 items-center justify-center mx-2 sm:mx-0">
              {selectedAnswers.map((word, index) => (
                <span
                  key={index}
                  className="bg-blue-600 text-white px-3 py-2 sm:px-4 sm:py-2 rounded-lg sm:rounded-xl text-lg sm:text-xl font-bold shadow-lg"
                  dir="rtl"
                >
                  {word}
                </span>
              ))}
            </div>

            {showAnswer && (
              <div className="text-center p-3 sm:p-4 rounded-lg bg-slate-700 mx-2 sm:mx-0">
                <p className={`text-base sm:text-lg font-semibold ${isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                  {isCorrect ? '✓ Correct!' : '✗ Incorrect'}
                </p>
                {feedbackBadge}
                <p className="text-gray-300 mt-2 text-base sm:text-lg" dir="rtl">{currentQuiz.arabic}</p>
                <p className="text-gray-400 text-sm mt-1">{currentQuiz.translation}</p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 px-2 sm:px-0">
              {currentQuiz.options?.map((option, index) => {
                const isSelected = selectedAnswers.includes(option)
                return (
                  <Button
                    key={index}
                    variant="outline"
                    className={`h-12 sm:h-14 text-base sm:text-xl font-bold border-slate-600 rounded-xl sm:rounded-2xl transition-all duration-200 ${
                      isSelected
                        ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500'
                        : 'bg-slate-700 hover:bg-slate-600 text-white'
                    }`}
                    onClick={() => handleWordSelect(option)}
                    dir="rtl"
                    disabled={showAnswer}
                  >
                    {option}
                  </Button>
                )
              })}
            </div>
          </div>
        )

      case "what-next":
        return (
          <div className="space-y-6 sm:space-y-8">
            <div className="text-center">
              {srsBanner}
              <p className="text-2xl sm:text-3xl font-bold text-white mb-3 sm:mb-4 leading-relaxed px-2" dir="rtl">
                {currentQuiz.arabic}
              </p>
              <p className="text-gray-300 text-base sm:text-lg mb-4 sm:mb-6 px-2">{currentQuiz.translation}</p>
              <p className="text-emerald-400 text-lg sm:text-xl font-semibold">What comes next?</p>
              <p className="text-emerald-400 text-xs sm:text-sm mt-2">
                {currentQuiz.surahName || selectedSurah.englishName} - Ayah {currentQuiz.ayahNumber}
              </p>
            </div>

            {showAnswer && (
              <div className="text-center p-3 sm:p-4 rounded-lg bg-slate-700 mx-2 sm:mx-0">
                <p className={`text-base sm:text-lg font-semibold ${isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                  {isCorrect ? '✓ Correct!' : '✗ Incorrect'}
                </p>
                {feedbackBadge}
                {!isCorrect && (
                  <p className="text-gray-300 mt-2 text-sm sm:text-base" dir="rtl">{currentQuiz.correctAnswer}</p>
                )}
              </div>
            )}

            <div className="space-y-3 sm:space-y-4 px-2 sm:px-0">
              {currentQuiz.nextOptions?.map((option, index) => (
                <Button
                  key={index}
                  variant={selectedAnswers.includes(option) ? "default" : "outline"}
                  className={`w-full h-12 sm:h-16 text-base sm:text-xl font-bold border-slate-600 rounded-xl sm:rounded-2xl transition-all duration-200 justify-center ${
                    selectedAnswers.includes(option)
                      ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500'
                      : 'bg-slate-700 hover:bg-slate-600 text-white'
                  }`}
                  onClick={() => setSelectedAnswers([option])}
                  dir="rtl"
                  disabled={showAnswer}
                >
                  {option}
                </Button>
              ))}
            </div>
          </div>
        )

      case "reorder":
        return (
          <div className="space-y-6 sm:space-y-8">
            <div className="text-center">
              {srsBanner}
              <p className="text-gray-300 text-base sm:text-lg mb-4 sm:mb-6 px-2">{currentQuiz.translation}</p>
              <p className="text-emerald-400 text-lg sm:text-xl font-semibold">Reorder the words</p>
              <p className="text-emerald-400 text-xs sm:text-sm mt-2">
                {currentQuiz.surahName || selectedSurah.englishName} - Ayah {currentQuiz.ayahNumber}
              </p>
            </div>

            <div className="bg-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 min-h-[80px] sm:min-h-[100px] flex flex-wrap gap-2 sm:gap-3 items-center justify-center mx-2 sm:mx-0">
              {draggedWords.map((word, index) => (
                <div
                  key={index}
                  draggable={!showAnswer}
                  onDragStart={(e) => handleDragStart(e, word, index)}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragOver={handleDragOver}
                  className={`bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 sm:px-4 sm:py-3 rounded-lg sm:rounded-xl text-base sm:text-xl font-bold transition-all duration-200 select-none shadow-lg ${
                    !showAnswer ? 'cursor-move hover:shadow-xl' : 'cursor-default'
                  }`}
                  dir="rtl"
                >
                  {word}
                </div>
              ))}
            </div>

            {showAnswer && (
              <div className="text-center p-3 sm:p-4 rounded-lg bg-slate-700 mx-2 sm:mx-0">
                <p className={`text-base sm:text-lg font-semibold ${isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                  {isCorrect ? '✓ Correct!' : '✗ Incorrect'}
                </p>
                {feedbackBadge}
                <p className="text-gray-300 mt-2 text-sm sm:text-base" dir="rtl">{currentQuiz.words?.join(' ')}</p>
              </div>
            )}

            <div className="text-center">
              <Button
                onClick={() => setDraggedWords([...currentQuiz.words!].sort(() => Math.random() - 0.5))}
                variant="outline"
                className="bg-slate-700 hover:bg-slate-600 border-slate-600 text-white rounded-xl text-sm sm:text-base px-4 py-2"
                disabled={showAnswer}
              >
                <RotateCcw className="w-3 h-3 sm:w-4 sm:h-4 mr-2" />
                Shuffle Again
              </Button>
            </div>
          </div>
        )

      case "full-surah":
        if (!quizData || quizData.length === 0) return null
        
        const currentVerse = quizData[currentVerseIndex]
        const totalVerses = quizData.length
        const memorizedCount = memorizedVerses.size
        
        return (
          <div className="space-y-6 sm:space-y-8">
            {/* Surah Header */}
            <div className="text-center border-b border-slate-700 pb-4 sm:pb-6">
              <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">
                {selectedSurah.englishName} ({selectedSurah.name})
              </h1>
              <p className="text-gray-300 text-sm sm:text-base">{selectedSurah.englishNameTranslation}</p>
              <p className="text-emerald-400 text-xs sm:text-sm mt-2">
                {totalVerses} verses • {selectedSurah.revelationType}
              </p>
            </div>

            {/* Progress Overview */}
            <div className="bg-slate-700 rounded-lg p-3 sm:p-4">
              <div className="flex justify-between items-center mb-2">
                <span className="text-white font-semibold text-sm sm:text-base">Memorization Progress</span>
                <span className="text-emerald-400 text-sm sm:text-base">{memorizedCount}/{totalVerses} verses</span>
              </div>
              <Progress value={(memorizedCount / totalVerses) * 100} className="h-2" />
            </div>

            {/* Mode Selection */}
            <div className="flex justify-center space-x-1 sm:space-x-2">
              {(['learn', 'test', 'review'] as const).map((mode) => (
                <Button
                  key={mode}
                  variant={memorizationMode === mode ? "default" : "outline"}
                  onClick={() => setMemorizationMode(mode)}
                  className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 text-sm sm:text-base px-3 sm:px-4"
                >
                  {mode.charAt(0).toUpperCase() + mode.slice(1)}
                </Button>
              ))}
            </div>

            {/* Current Verse Display */}
            <div className="bg-slate-800 rounded-lg p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-2 sm:gap-0">
                <span className="text-xs sm:text-sm text-gray-400">
                  Verse {currentVerseIndex + 1} of {totalVerses}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowTranslation(!showTranslation)}
                    className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 text-xs sm:text-sm"
                  >
                    {showTranslation ? 'Hide' : 'Show'} Translation
                  </Button>
                  <Button
                    onClick={playAudio}
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700 text-xs sm:text-sm"
                    disabled={isPlaying}
                  >
                    {isPlaying ? <Volume2 className="w-3 h-3 sm:w-4 sm:h-4" /> : <Play className="w-3 h-3 sm:w-4 sm:h-4" />}
                  </Button>
                </div>
              </div>

              {/* Arabic Text */}
              <div className="text-center mb-4 sm:mb-6">
                <p className="text-2xl sm:text-3xl font-bold text-white mb-3 sm:mb-4 leading-relaxed px-2" dir="rtl">
                  {memorizationMode === 'test' && !showAnswer ? '...' : currentVerse.arabic}
                </p>
                
                {showTranslation && (
                  <p className="text-gray-300 text-base sm:text-lg px-2">
                    {currentVerse.translation}
                  </p>
                )}
              </div>

              {/* Test Mode Input */}
              {memorizationMode === 'test' && !showAnswer && (
                <div className="space-y-3 sm:space-y-4">
                  <textarea
                    value={userInput}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setUserInput(e.target.value)}
                    placeholder="Type the verse in Arabic..."
                    className="w-full h-20 sm:h-24 p-3 bg-slate-700 border border-slate-600 rounded-lg text-white text-right text-sm sm:text-base"
                    dir="rtl"
                  />
                  <div className="text-center">
                    <Button
                      onClick={checkAnswer}
                      disabled={!userInput.trim()}
                      className="bg-emerald-600 hover:bg-emerald-700 text-sm sm:text-base px-4 sm:px-6"
                    >
                      Check My Answer
                    </Button>
                  </div>
                </div>
              )}

              {/* Answer feedback for test mode */}
              {memorizationMode === 'test' && showAnswer && (
                <div className="text-center p-3 sm:p-4 rounded-lg bg-slate-700">
                  <p className={`text-base sm:text-lg font-semibold ${isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                    {isCorrect ? '✓ Excellent!' : '✗ Keep practicing'}
                  </p>
                  {!isCorrect && (
                    <p className="text-gray-300 mt-2 text-sm sm:text-base" dir="rtl">{currentVerse.arabic}</p>
                  )}
                </div>
              )}
            </div>

            {/* Verse Navigation */}
            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 sm:gap-0">
              <Button
                variant="outline"
                onClick={() => setCurrentVerseIndex(Math.max(0, currentVerseIndex - 1))}
                disabled={currentVerseIndex === 0}
                className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 text-sm sm:text-base w-full sm:w-auto"
              >
                Previous Verse
              </Button>

              <div className="flex space-x-2">
                <Button
                  variant={memorizedVerses.has(currentVerseIndex) ? "default" : "outline"}
                  onClick={async () => {
                    const nextMemorized = !memorizedVerses.has(currentVerseIndex)
                    const newMemorized = new Set(memorizedVerses)
                    if (nextMemorized) {
                      newMemorized.add(currentVerseIndex)
                    } else {
                      newMemorized.delete(currentVerseIndex)
                    }
                    setMemorizedVerses(newMemorized)

                    try {
                      const res = await fetch("/api/progress", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "toggle-memorized",
                          surahNumber: selectedSurah.number,
                          ayahNumber: currentVerse.ayahNumber,
                          memorized: nextMemorized,
                        }),
                      })
                      if (res.ok) {
                        const data = await res.json()
                        if (data.dashboard) setDashboard(data.dashboard)
                      }
                    } catch (err) {
                      console.error("Failed to toggle memorized status:", err)
                    }
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-xs sm:text-sm px-3 sm:px-4"
                >
                  {memorizedVerses.has(currentVerseIndex) ? '✓ Memorized' : 'Mark as Memorized'}
                </Button>
              </div>

              <Button
                variant="outline"
                onClick={() => setCurrentVerseIndex(Math.min(totalVerses - 1, currentVerseIndex + 1))}
                disabled={currentVerseIndex === totalVerses - 1}
                className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 text-sm sm:text-base w-full sm:w-auto"
              >
                Next Verse
              </Button>
            </div>

            {/* Quick Verse Navigator */}
            <div className="bg-slate-800 rounded-lg p-3 sm:p-4">
              <h3 className="text-white font-semibold mb-3 text-sm sm:text-base">Quick Navigation</h3>
              <div className="grid grid-cols-8 sm:grid-cols-10 gap-1 sm:gap-2 max-h-32 overflow-y-auto">
                {quizData.map((_, index) => (
                  <Button
                    key={index}
                    variant={currentVerseIndex === index ? "default" : "outline"}
                    size="sm"
                    onClick={() => setCurrentVerseIndex(index)}
                    className={`h-7 w-7 sm:h-8 sm:w-8 p-0 text-xs ${
                      memorizedVerses.has(index) 
                        ? 'bg-green-600 border-green-500 text-white hover:bg-green-700' 
                        : 'bg-slate-700 border-slate-600 text-white hover:bg-slate-600'
                    }`}
                  >
                    {index + 1}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  if (view === "complete") {
    return (
      <LessonCompleteScreen
        surahName={
          currentMode === "daily-hifz" ? "Daily Hifz" : selectedSurah.englishName
        }
        xpEarned={lessonStats.xp}
        correctCount={lessonStats.correct}
        totalCount={quizData.length}
        streakDays={streak}
        onBackToPath={() => {
          setView("path")
          fetchDashboard(selectedSurah.number)
        }}
        onPracticeAgain={() => {
          setView("lesson")
          loadQuizData()
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white">
      <audio ref={audioRef} />

      {view === "path" ? (
        <>
          {/* Duolingo Roadmap Header */}
          <div className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur-md border-b border-slate-800 px-3 sm:px-6 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500 flex items-center justify-center shadow">
                <BookOpen className="w-4 h-4 text-slate-950" />
              </div>
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                Hifzo
              </span>
            </div>

            <div className="flex items-center space-x-3 sm:space-x-4">
              {dashboard && (
                <>
                  <div className="flex items-center space-x-1" title="Hearts">
                    <Heart className="w-4 h-4 sm:w-5 sm:h-5 text-rose-500 fill-rose-500" />
                    <span className="text-sm sm:text-base font-bold">{dashboard.user.hearts}</span>
                  </div>
                  <div className="flex items-center space-x-1" title="Total XP">
                    <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 fill-amber-400" />
                    <span className="text-sm sm:text-base font-bold">{dashboard.user.xp}</span>
                  </div>
                </>
              )}
              <div className="flex items-center space-x-1" title="Daily Streak">
                <Flame className="w-5 h-5 sm:w-6 sm:h-6 text-orange-500" />
                <span className="text-lg sm:text-xl font-bold">{streak}</span>
              </div>
              {dashboard && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowFriendsModal(true)}
                    className="bg-slate-800 border-slate-700 text-white hover:bg-slate-700 text-xs sm:text-sm px-2.5"
                    title="Friends & Leaderboard"
                  >
                    <Users className="w-3.5 h-3.5 sm:mr-1.5 text-blue-400" />
                    <span className="hidden sm:inline">Friends</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAccountModal(true)}
                    className="bg-slate-800 border-slate-700 text-white hover:bg-slate-700 text-xs sm:text-sm px-2.5"
                  >
                    <User className="w-3.5 h-3.5 sm:mr-1.5 text-emerald-400" />
                    <span className="hidden sm:inline truncate max-w-[100px]">
                      {dashboard.user.displayName}
                    </span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Hifz Daily Goal & 3-Tier Memory Dashboard */}
          <div className="max-w-xl mx-auto pt-4">
            {dashboard && (
              <HifzDashboardBar
                dashboard={dashboard}
                isDailyHifzActive={false}
                onStartDailyHifz={() => handleStartLesson(selectedSurah, "daily-hifz")}
              />
            )}
          </div>

          {/* Duolingo-style Winding Surah Roadmap */}
          <HifzRoadmap
            surahMastery={dashboard?.surahMastery ?? {}}
            selectedSurahNumber={selectedSurah.number}
            onStartSurahLesson={(surah, mode) => handleStartLesson(surah, mode)}
            onOpenAllSurahs={() => setShowSurahList(true)}
          />
        </>
      ) : (
        <>
          {/* Duolingo Focused Lesson Header */}
          <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-4 pb-2 flex items-center gap-3 sm:gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setView("path")
                fetchDashboard(selectedSurah.number)
              }}
              className="text-gray-400 hover:text-white hover:bg-slate-800 p-2 rounded-xl"
              title="Exit Lesson"
            >
              <X className="w-5 h-5" />
            </Button>

            <div className="flex-1">
              <Progress value={progress} className="h-3 bg-slate-700" />
            </div>

            {dashboard && (
              <div className="flex items-center space-x-1 shrink-0" title="Hearts">
                <Heart className="w-5 h-5 text-rose-500 fill-rose-500" />
                <span className="text-base font-bold">{dashboard.user.hearts}</span>
              </div>
            )}
          </div>

          <div className="max-w-2xl mx-auto px-3 sm:px-4 mb-4 flex justify-between items-center text-xs text-gray-400">
            <span>
              {currentMode === "daily-hifz"
                ? "Daily Hifz (Smart SRS)"
                : `${selectedSurah.englishName} • ${
                    currentMode === "full-surah" ? "Full Surah" : "Lesson"
                  }`}
            </span>
            <span>
              {currentMode === "full-surah"
                ? `${memorizedVerses.size}/${quizData.length} memorized`
                : `${currentQuizIndex + 1} / ${Math.max(1, quizData.length)}`}
            </span>
          </div>

          {/* Main Lesson Card */}
          <div className="max-w-2xl mx-auto px-3 sm:px-4 pb-32">
            <Card className="bg-slate-800/60 border-slate-700 p-4 sm:p-6 md:p-8 rounded-2xl">
              {renderQuizContent()}
            </Card>
          </div>

          {/* Duolingo Bottom Action & Feedback Drawer */}
          <div
            className={`fixed bottom-0 left-0 right-0 border-t transition-colors duration-200 p-4 z-30 ${
              showAnswer
                ? isCorrect
                  ? "bg-emerald-950/95 border-emerald-700"
                  : "bg-rose-950/95 border-rose-700"
                : "bg-slate-900/95 border-slate-800 backdrop-blur-sm"
            }`}
          >
            <div className="flex items-center justify-between max-w-2xl mx-auto gap-3">
              {!showAnswer ? (
                <>
                  <Button
                    variant="outline"
                    onClick={() => setShowHint(!showHint)}
                    className="bg-slate-800 hover:bg-slate-700 border-slate-600 text-white rounded-xl px-4 text-sm"
                  >
                    <Lightbulb className="w-4 h-4 mr-1.5 text-amber-400" />
                    Hint
                  </Button>

                  {currentMode === "full-surah" ? (
                    <Button
                      onClick={() => {
                        setView("path")
                        fetchDashboard(selectedSurah.number)
                      }}
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold border-b-4 border-emerald-700 active:border-b-0 rounded-xl px-6 h-11"
                    >
                      Done Studying
                    </Button>
                  ) : (
                    <Button
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold border-b-4 border-emerald-700 active:border-b-0 rounded-xl px-8 h-11 text-base"
                      onClick={checkAnswer}
                      disabled={
                        (activeMode === "fill-blank" && selectedAnswers.length === 0) ||
                        (activeMode === "tap-hear" && selectedAnswers.length === 0) ||
                        (activeMode === "what-next" && selectedAnswers.length === 0) ||
                        (activeMode === "reorder" && draggedWords.length === 0)
                      }
                    >
                      Check
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isCorrect ? (
                      <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-7 h-7 text-rose-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`font-extrabold text-sm sm:text-base ${
                          isCorrect ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {isCorrect ? "Awesome!" : "Not quite — keep going!"}
                      </p>
                      {lastReviewFeedback && (
                        <p className="text-xs text-gray-300 truncate">
                          +{lastReviewFeedback.xpEarned} XP •{" "}
                          {lastReviewFeedback.tier.toUpperCase()} • Strength{" "}
                          {lastReviewFeedback.strengthAfter}%
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    className={`font-extrabold border-b-4 active:border-b-0 rounded-xl px-7 h-11 text-base shrink-0 ${
                      isCorrect
                        ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-700"
                        : "bg-rose-500 hover:bg-rose-400 text-white border-rose-700"
                    }`}
                    onClick={nextQuestion}
                  >
                    {currentQuizIndex < quizData.length - 1 ? "Continue" : "Finish"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Surah Selection Modal */}
      {showSurahList && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-slate-800 rounded-lg w-full max-w-2xl max-h-[85vh] sm:max-h-[80vh] flex flex-col">
            <div className="p-4 sm:p-6 border-b border-slate-700">
              <div className="flex items-center justify-between mb-3 sm:mb-4">
                <h2 className="text-xl sm:text-2xl font-bold">Select Surah</h2>
                <Button
                  variant="outline"
                  onClick={() => setShowSurahList(false)}
                  className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 p-2"
                >
                  ✕
                </Button>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <Input
                  type="text"
                  placeholder="Search surahs..."
                  value={searchTerm}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value)}
                  className="pl-10 bg-slate-700 border-slate-600 text-white text-sm sm:text-base"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 sm:p-6">
              <div className="grid gap-2">
                {filteredSurahs.map((surah: SurahInfo) => {
                  const mastery = dashboard?.surahMastery[surah.number]
                  return (
                    <Button
                      key={surah.number}
                      variant="outline"
                      className="justify-start h-auto p-3 sm:p-4 bg-slate-700 border-slate-600 text-white hover:bg-slate-600"
                      onClick={() => {
                        setShowSurahList(false)
                        setSearchTerm("")
                        handleStartLesson(surah, "smart-lesson")
                      }}
                    >
                      <div className="text-left w-full">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm sm:text-base">{surah.number}.</span>
                            <span className="font-semibold text-sm sm:text-base">{surah.englishName}</span>
                            <span className="text-xs sm:text-sm text-gray-400">({surah.numberOfAyahs} ayahs)</span>
                          </div>
                          {mastery && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full">
                                {mastery.memorizedAyahs}/{surah.numberOfAyahs} memorized
                              </span>
                              {mastery.dueAyahs > 0 && (
                                <span className="text-xs bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full">
                                  {mastery.dueAyahs} due
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm text-gray-400 mt-1">
                          {surah.englishNameTranslation} • {surah.revelationType}
                        </div>
                      </div>
                    </Button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hint Modal */}
      {showHint && currentQuiz && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-slate-800 rounded-lg w-full max-w-md p-4 sm:p-6 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3 sm:mb-4">
              <h3 className="text-lg sm:text-xl font-bold">Hint</h3>
              <Button
                variant="outline"
                onClick={() => setShowHint(false)}
                className="bg-slate-700 border-slate-600 text-white hover:bg-slate-600 p-2"
              >
                ✕
              </Button>
            </div>
            <div className="space-y-3 sm:space-y-4">
              {activeMode === "fill-blank" && currentQuiz.correctAnswer ? (
                <>
                  <p className="text-gray-300 text-sm sm:text-base">Hint for the missing word:</p>
                  <p className="text-white text-sm sm:text-base">
                    The correct word is: <span className="text-emerald-400 font-bold text-base sm:text-lg" dir="rtl">{currentQuiz.correctAnswer}</span>
                  </p>
                  <p className="text-gray-300 text-xs sm:text-sm mt-2">Full verse translation:</p>
                  <p className="text-gray-400 text-xs sm:text-sm">{currentQuiz.translation}</p>
                </>
              ) : activeMode === "what-next" && currentQuiz.correctAnswer ? (
                <>
                  <p className="text-gray-300 text-sm sm:text-base">What comes next:</p>
                  <p className="text-white text-sm sm:text-base" dir="rtl">{currentQuiz.correctAnswer}</p>
                  <p className="text-gray-300 text-xs sm:text-sm mt-2">Current verse translation:</p>
                  <p className="text-gray-400 text-xs sm:text-sm">{currentQuiz.translation}</p>
                </>
              ) : activeMode === "tap-hear" ? (
                <>
                  <p className="text-gray-300 text-sm sm:text-base">Correct order:</p>
                  <p className="text-white text-sm sm:text-base" dir="rtl">{currentQuiz.arabic}</p>
                  <p className="text-gray-300 text-xs sm:text-sm mt-2">Translation:</p>
                  <p className="text-gray-400 text-xs sm:text-sm">{currentQuiz.translation}</p>
                </>
              ) : activeMode === "reorder" && currentQuiz.words ? (
                <>
                  <p className="text-gray-300 text-sm sm:text-base">Correct word order:</p>
                  <p className="text-white text-sm sm:text-base" dir="rtl">{currentQuiz.words.join(' ')}</p>
                  <p className="text-gray-300 text-xs sm:text-sm mt-2">Translation:</p>
                  <p className="text-gray-400 text-xs sm:text-sm">{currentQuiz.translation}</p>
                </>
              ) : (
                <>
                  <p className="text-gray-300 text-sm sm:text-base">Translation:</p>
                  <p className="text-white text-sm sm:text-base">{currentQuiz.translation}</p>
                </>
              )}
              <p className="text-xs sm:text-sm text-gray-400">
                From {currentQuiz.surahName || selectedSurah.englishName}, Ayah {currentQuiz.ayahNumber}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Account & Profile Modal */}
      {showAccountModal && dashboard && (
        <AccountModal
          user={dashboard.user}
          onClose={() => setShowAccountModal(false)}
          onAuthSuccess={() => {
            fetchDashboard(selectedSurah.number)
            if (currentMode === "daily-hifz") {
              loadQuizData()
            }
          }}
          onUpdateSettings={async (settings) => {
            const res = await fetch("/api/progress", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "settings", ...settings }),
            })
            if (res.ok) {
              const data = await res.json()
              if (data.dashboard) setDashboard(data.dashboard)
            }
          }}
        />
      )}

      {/* Friends & Leaderboard Modal */}
      {showFriendsModal && dashboard && (
        <FriendsModal
          user={dashboard.user}
          onClose={() => setShowFriendsModal(false)}
        />
      )}
    </div>
  )
}
