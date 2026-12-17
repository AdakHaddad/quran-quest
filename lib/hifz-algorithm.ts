export type HifzTier = "sabaq" | "sabqi" | "manzil"
export type ReviewQuality = 0 | 1 | 2 | 3 // 0: Forgot/Wrong, 1: Hard (with hint), 2: Good, 3: Easy
export type RecommendedQuizMode = "fill-blank" | "tap-hear" | "reorder" | "what-next"

export interface AyahMemoryState {
  surahNumber: number
  ayahNumber: number
  tier: HifzTier
  easeFactor: number
  intervalDays: number
  repetitions: number
  lapses: number
  halfLifeDays: number
  lastReviewedAt: string | null
  nextReviewAt: string | null
  mastered: boolean
}

export interface ReviewOutcome {
  nextState: AyahMemoryState
  xpEarned: number
  strengthAfter: number
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Compute current memory strength (0-100) using Duolingo-style Half-Life Regression:
 * R(t) = 2^(-elapsedDays / halfLifeDays)
 */
export function computeMemoryStrength(
  state: Pick<AyahMemoryState, "lastReviewedAt" | "halfLifeDays" | "repetitions">,
  now: Date = new Date()
): number {
  if (!state.lastReviewedAt || state.repetitions === 0) {
    return 0
  }
  const elapsedMs = Math.max(0, now.getTime() - new Date(state.lastReviewedAt).getTime())
  const elapsedDays = elapsedMs / MS_PER_DAY
  const halfLife = Math.max(0.25, state.halfLifeDays || 1)
  const recall = Math.pow(2, -elapsedDays / halfLife)
  return Math.max(0, Math.min(100, Math.round(recall * 100)))
}

/**
 * Classify an ayah into Hifz tiers:
 * - sabaq: new or currently being memorized (< 1 day interval)
 * - sabqi: recently memorized (1 to 13 days interval), needs frequent revision
 * - manzil: mature long-term memorization (>= 14 days interval)
 */
export function classifyHifzTier(intervalDays: number, repetitions: number): HifzTier {
  if (repetitions === 0 || intervalDays < 1) return "sabaq"
  if (intervalDays < 14) return "sabqi"
  return "manzil"
}

/**
 * Map a quiz interaction into a ReviewQuality score.
 */
export function qualityFromQuizResult(isCorrect: boolean, usedHint: boolean): ReviewQuality {
  if (!isCorrect) return 0
  if (usedHint) return 1
  return 2
}

/**
 * Hybrid Duolingo HLR + SM-2 + Hifz Tier update.
 */
export function computeNextReview(
  current: AyahMemoryState,
  quality: ReviewQuality,
  streak: number = 0,
  now: Date = new Date()
): ReviewOutcome {
  let { easeFactor, intervalDays, repetitions, lapses, halfLifeDays } = current

  if (quality === 0) {
    repetitions = 0
    lapses += 1
    easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)))
    intervalDays = 0.25 // 6 hours
    halfLifeDays = Math.max(0.5, Number((Math.max(1, halfLifeDays) * 0.5).toFixed(2)))
  } else {
    repetitions += 1
    if (repetitions === 1) {
      intervalDays = quality === 3 ? 2 : 1
    } else if (repetitions === 2) {
      intervalDays = quality === 3 ? 6 : 3
    } else {
      const qualityMultiplier = quality === 1 ? 0.8 : quality === 3 ? 1.3 : 1.0
      intervalDays = Math.min(
        180,
        Math.max(1, Math.round(intervalDays * easeFactor * qualityMultiplier * 10) / 10)
      )
    }

    const delta = 0.1 - (3 - quality) * (0.08 + (3 - quality) * 0.02)
    easeFactor = Math.min(3.0, Math.max(1.3, Number((easeFactor + delta).toFixed(2))))
    // Align half-life so recall probability at nextReviewAt is ~62%
    halfLifeDays = Math.min(180, Math.max(1, Number((intervalDays * 1.44).toFixed(2))))
  }

  const tier = classifyHifzTier(intervalDays, repetitions)
  const mastered = tier === "manzil" && repetitions >= 5
  const nextReviewAt = new Date(now.getTime() + intervalDays * MS_PER_DAY).toISOString()
  const lastReviewedAt = now.toISOString()

  const nextState: AyahMemoryState = {
    surahNumber: current.surahNumber,
    ayahNumber: current.ayahNumber,
    tier,
    easeFactor,
    intervalDays,
    repetitions,
    lapses,
    halfLifeDays,
    lastReviewedAt,
    nextReviewAt,
    mastered,
  }

  const xpEarned = calculateXP(quality, tier, streak)
  const strengthAfter = computeMemoryStrength(nextState, now)

  return { nextState, xpEarned, strengthAfter }
}

export function calculateXP(quality: ReviewQuality, tier: HifzTier, streak: number): number {
  if (quality === 0) return 2 // Effort XP
  const base = quality === 1 ? 5 : quality === 2 ? 10 : 15
  const streakBonus = Math.min(10, Math.max(0, streak) * 2)
  const tierBonus = tier === "manzil" ? 5 : tier === "sabqi" ? 2 : 0
  return base + streakBonus + tierBonus
}

/**
 * Duolingo-style progressive scaffolding:
 * Newer ayahs get recognition exercises; stronger ayahs get active recall & verse linking.
 */
export function recommendModeForAyah(state: Pick<AyahMemoryState, "repetitions" | "lapses">): RecommendedQuizMode {
  if (state.repetitions === 0) return "fill-blank"
  if (state.repetitions === 1) return "tap-hear"
  if (state.repetitions === 2) return "reorder"
  return "what-next"
}

export function createInitialAyahState(surahNumber: number, ayahNumber: number): AyahMemoryState {
  return {
    surahNumber,
    ayahNumber,
    tier: "sabaq",
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    halfLifeDays: 1,
    lastReviewedAt: null,
    nextReviewAt: null,
    mastered: false,
  }
}

export interface DailyQueueItem {
  surahNumber: number
  ayahNumber: number
  tier: HifzTier
  reason: "overdue-sabqi" | "overdue-manzil" | "active-sabaq" | "new-sabaq"
  strength: number
  recommendedMode: RecommendedQuizMode
  dueAt: string | null
}

/**
 * Build a balanced Daily Hifz Queue following traditional Hifz priority:
 * 1. Overdue Sabqi (recent verses at highest risk of decay)
 * 2. Overdue Manzil (long-term retention)
 * 3. Active Sabaq (verses currently in learning)
 * 4. New Sabaq (next unlearned ayahs in the target surah)
 */
export function buildDailyHifzQueue(
  existingStates: AyahMemoryState[],
  targetSurahNumber: number,
  targetSurahTotalAyahs: number,
  options: { maxItems?: number; maxNewSabaq?: number; now?: Date } = {}
): DailyQueueItem[] {
  const maxItems = options.maxItems ?? 12
  const maxNewSabaq = options.maxNewSabaq ?? 4
  const now = options.now ?? new Date()
  const nowMs = now.getTime()

  const dueSabqi: DailyQueueItem[] = []
  const dueManzil: DailyQueueItem[] = []
  const activeSabaq: DailyQueueItem[] = []

  const existingMap = new Map<string, AyahMemoryState>()

  for (const st of existingStates) {
    existingMap.set(`${st.surahNumber}:${st.ayahNumber}`, st)
    const isDue = !st.nextReviewAt || new Date(st.nextReviewAt).getTime() <= nowMs
    const strength = computeMemoryStrength(st, now)
    const recommendedMode = recommendModeForAyah(st)

    if (st.tier === "sabqi" && isDue) {
      dueSabqi.push({
        surahNumber: st.surahNumber,
        ayahNumber: st.ayahNumber,
        tier: st.tier,
        reason: "overdue-sabqi",
        strength,
        recommendedMode,
        dueAt: st.nextReviewAt,
      })
    } else if (st.tier === "manzil" && isDue) {
      dueManzil.push({
        surahNumber: st.surahNumber,
        ayahNumber: st.ayahNumber,
        tier: st.tier,
        reason: "overdue-manzil",
        strength,
        recommendedMode,
        dueAt: st.nextReviewAt,
      })
    } else if (st.tier === "sabaq" && isDue) {
      activeSabaq.push({
        surahNumber: st.surahNumber,
        ayahNumber: st.ayahNumber,
        tier: st.tier,
        reason: "active-sabaq",
        strength,
        recommendedMode,
        dueAt: st.nextReviewAt,
      })
    }
  }

  // Sort weakest strength first within each bucket
  dueSabqi.sort((a, b) => a.strength - b.strength)
  dueManzil.sort((a, b) => a.strength - b.strength)
  activeSabaq.sort((a, b) => a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber)

  const queue: DailyQueueItem[] = [...dueSabqi, ...dueManzil, ...activeSabaq].slice(0, maxItems)

  // Fill remaining capacity with new Sabaq ayahs from targetSurahNumber
  if (queue.length < maxItems) {
    let addedNew = 0
    for (let ayah = 1; ayah <= targetSurahTotalAyahs && queue.length < maxItems && addedNew < maxNewSabaq; ayah++) {
      if (!existingMap.has(`${targetSurahNumber}:${ayah}`)) {
        queue.push({
          surahNumber: targetSurahNumber,
          ayahNumber: ayah,
          tier: "sabaq",
          reason: "new-sabaq",
          strength: 0,
          recommendedMode: "fill-blank",
          dueAt: null,
        })
        addedNew++
      }
    }
  }

  return queue
}
