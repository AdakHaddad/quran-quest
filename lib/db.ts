import { createClient, type Client, type InValue } from "@libsql/client"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import {
  buildDailyHifzQueue,
  computeMemoryStrength,
  computeNextReview,
  createInitialAyahState,
  type AyahMemoryState,
  type DailyQueueItem,
  type HifzTier,
  type ReviewQuality,
} from "./hifz-algorithm"
import { getSurahByNumber } from "./surah-data"

export interface UserProfile {
  id: string
  username: string
  displayName: string
  hasPin: boolean
  xp: number
  dailyXp: number
  dailyGoal: number
  streakDays: number
  longestStreak: number
  lastStudyDate: string | null
  hearts: number
  currentSurah: number
  reminderHour: number
  createdAt: string
}

export interface SurahMasterySummary {
  surahNumber: number
  totalAyahs: number
  startedAyahs: number
  memorizedAyahs: number
  masteredAyahs: number
  dueAyahs: number
  avgStrength: number
}

export interface UserDashboardData {
  user: UserProfile
  stats: {
    sabaqCount: number
    sabqiCount: number
    manzilCount: number
    masteredCount: number
    dueCount: number
    totalReviews: number
  }
  surahMastery: Record<number, SurahMasterySummary>
  dailyQueue: DailyQueueItem[]
  ayahStatesForCurrentSurah: Record<number, AyahMemoryState & { strength: number }>
}

export interface FriendSummary {
  id: string
  username: string
  displayName: string
  xp: number
  dailyXp: number
  dailyGoal: number
  streakDays: number
  weeklyXp: number
  hasPush: boolean
  isSelf?: boolean
}

export interface FriendsDashboardData {
  friends: FriendSummary[]
  incomingRequests: Array<{ id: string; username: string; displayName: string; createdAt: string }>
  outgoingRequests: Array<{ id: string; username: string; displayName: string; createdAt: string }>
  leaderboard: FriendSummary[]
}

export interface PushSubscriptionRecord {
  endpoint: string
  userId: string
  p256dh: string
  auth: string
  reminderHour: number
  lastNotifiedDate: string | null
}

let clientInstance: Client | null = null
let schemaPromise: Promise<void> | null = null

function getClient(): Client {
  if (clientInstance) return clientInstance

  const tursoUrl = process.env.TURSO_DATABASE_URL
  if (tursoUrl) {
    clientInstance = createClient({
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN,
    })
    return clientInstance
  }

  const localPath = process.env.HIFZ_DB_PATH || path.join(process.cwd(), "data", "hifz.db")
  const dir = path.dirname(localPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  clientInstance = createClient({
    url: `file:${localPath}`,
  })
  return clientInstance
}

async function ensureSchema(): Promise<Client> {
  const client = getClient()
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          display_name TEXT NOT NULL,
          pin_hash TEXT,
          xp INTEGER NOT NULL DEFAULT 0,
          daily_xp INTEGER NOT NULL DEFAULT 0,
          daily_goal INTEGER NOT NULL DEFAULT 50,
          streak_days INTEGER NOT NULL DEFAULT 0,
          longest_streak INTEGER NOT NULL DEFAULT 0,
          last_study_date TEXT,
          hearts INTEGER NOT NULL DEFAULT 5,
          current_surah INTEGER NOT NULL DEFAULT 1,
          reminder_hour INTEGER NOT NULL DEFAULT 8,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ayah_progress (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          surah_number INTEGER NOT NULL,
          ayah_number INTEGER NOT NULL,
          tier TEXT NOT NULL DEFAULT 'sabaq',
          ease_factor REAL NOT NULL DEFAULT 2.5,
          interval_days REAL NOT NULL DEFAULT 0,
          repetitions INTEGER NOT NULL DEFAULT 0,
          lapses INTEGER NOT NULL DEFAULT 0,
          half_life_days REAL NOT NULL DEFAULT 1,
          last_reviewed_at TEXT,
          next_review_at TEXT,
          mastered INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, surah_number, ayah_number)
        );

        CREATE INDEX IF NOT EXISTS idx_ayah_progress_user_due
          ON ayah_progress (user_id, next_review_at);

        CREATE TABLE IF NOT EXISTS study_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          surah_number INTEGER NOT NULL,
          ayah_number INTEGER NOT NULL,
          mode TEXT NOT NULL,
          quality INTEGER NOT NULL,
          xp_earned INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_study_logs_user_created
          ON study_logs (user_id, created_at);

        CREATE TABLE IF NOT EXISTS friendships (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, friend_id)
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          endpoint TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          reminder_hour INTEGER NOT NULL DEFAULT 8,
          last_notified_date TEXT,
          created_at TEXT NOT NULL
        );
      `)
      // Safe migration for existing local DBs created before reminder_hour was added
      try {
        await client.execute(`ALTER TABLE users ADD COLUMN reminder_hour INTEGER NOT NULL DEFAULT 8`)
      } catch {
        // Column already exists
      }
    })()
  }
  await schemaPromise
  return client
}

function toLocalDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

function yesterdayDateString(date: Date = new Date()): string {
  return new Date(date.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function mapUserRow(row: Record<string, InValue>): UserProfile {
  const today = toLocalDateString()
  const lastDate = row.last_study_date ? String(row.last_study_date) : null
  const dailyXp = lastDate === today ? Number(row.daily_xp || 0) : 0
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    hasPin: Boolean(row.pin_hash),
    xp: Number(row.xp || 0),
    dailyXp,
    dailyGoal: Number(row.daily_goal || 50),
    streakDays: Number(row.streak_days || 0),
    longestStreak: Number(row.longest_streak || 0),
    lastStudyDate: lastDate,
    hearts: Number(row.hearts ?? 5),
    currentSurah: Number(row.current_surah || 1),
    reminderHour: Number(row.reminder_hour ?? 8),
    createdAt: String(row.created_at),
  }
}

function mapAyahRow(row: Record<string, InValue>): AyahMemoryState {
  return {
    surahNumber: Number(row.surah_number),
    ayahNumber: Number(row.ayah_number),
    tier: String(row.tier) as HifzTier,
    easeFactor: Number(row.ease_factor),
    intervalDays: Number(row.interval_days),
    repetitions: Number(row.repetitions),
    lapses: Number(row.lapses),
    halfLifeDays: Number(row.half_life_days),
    lastReviewedAt: row.last_reviewed_at ? String(row.last_reviewed_at) : null,
    nextReviewAt: row.next_review_at ? String(row.next_review_at) : null,
    mastered: Boolean(row.mastered),
  }
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex")
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex")
  return `${salt}:${derived}`
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(":")
  if (!salt || !hashHex) return false
  const derived = crypto.scryptSync(pin, salt, 32)
  const expected = Buffer.from(hashHex, "hex")
  if (derived.length !== expected.length) return false
  return crypto.timingSafeEqual(derived, expected)
}

export async function createSession(userId: string): Promise<string> {
  const db = await ensureSchema()
  const token = crypto.randomBytes(32).toString("hex")
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
  await db.execute({
    sql: `INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
    args: [token, userId, expiresAt, now.toISOString()],
  })
  return token
}

export async function getUserBySessionToken(
  token: string | undefined | null
): Promise<UserProfile | null> {
  if (!token) return null
  const db = await ensureSchema()
  const res = await db.execute({
    sql: `SELECT u.* FROM users u
          JOIN sessions s ON s.user_id = u.id
          WHERE s.token = ? AND s.expires_at > ?`,
    args: [token, new Date().toISOString()],
  })
  const row = res.rows[0]
  return row ? mapUserRow(row as unknown as Record<string, InValue>) : null
}

export async function deleteSession(token: string): Promise<void> {
  const db = await ensureSchema()
  await db.execute({ sql: `DELETE FROM sessions WHERE token = ?`, args: [token] })
}

export async function createGuestUser(): Promise<{ user: UserProfile; token: string }> {
  const db = await ensureSchema()
  const id = crypto.randomUUID()
  const suffix = id.slice(0, 6)
  const username = `guest_${suffix}`
  const now = new Date().toISOString()

  await db.execute({
    sql: `INSERT INTO users (id, username, display_name, pin_hash, created_at)
          VALUES (?, ?, ?, NULL, ?)`,
    args: [id, username, "Guest Learner", now],
  })

  const res = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [id] })
  const token = await createSession(id)
  return { user: mapUserRow(res.rows[0] as unknown as Record<string, InValue>), token }
}

export async function registerOrLoginUser(params: {
  username: string
  displayName?: string
  pin?: string
  upgradeGuestUserId?: string
}): Promise<{ user: UserProfile; token: string; created: boolean }> {
  const db = await ensureSchema()
  const cleanUsername = params.username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "")
  if (cleanUsername.length < 2) {
    throw new Error("Username must be at least 2 alphanumeric characters.")
  }

  const existingRes = await db.execute({
    sql: `SELECT * FROM users WHERE username = ?`,
    args: [cleanUsername],
  })
  const existing = existingRes.rows[0] as unknown as Record<string, InValue> | undefined

  if (existing) {
    if (existing.pin_hash) {
      if (!params.pin || !verifyPin(params.pin, String(existing.pin_hash))) {
        throw new Error("Invalid PIN for this account.")
      }
    }
    const token = await createSession(String(existing.id))
    return { user: mapUserRow(existing), token, created: false }
  }

  const pinHash = params.pin && params.pin.trim().length > 0 ? hashPin(params.pin.trim()) : null
  const displayName = (params.displayName || params.username).trim().slice(0, 40)

  if (params.upgradeGuestUserId) {
    const guestRes = await db.execute({
      sql: `SELECT * FROM users WHERE id = ?`,
      args: [params.upgradeGuestUserId],
    })
    const guest = guestRes.rows[0] as unknown as Record<string, InValue> | undefined
    if (guest && String(guest.username).startsWith("guest_") && !guest.pin_hash) {
      await db.execute({
        sql: `UPDATE users SET username = ?, display_name = ?, pin_hash = ? WHERE id = ?`,
        args: [cleanUsername, displayName, pinHash, String(guest.id)],
      })
      const updatedRes = await db.execute({
        sql: `SELECT * FROM users WHERE id = ?`,
        args: [String(guest.id)],
      })
      const token = await createSession(String(guest.id))
      return {
        user: mapUserRow(updatedRes.rows[0] as unknown as Record<string, InValue>),
        token,
        created: true,
      }
    }
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.execute({
    sql: `INSERT INTO users (id, username, display_name, pin_hash, created_at)
          VALUES (?, ?, ?, ?, ?)`,
    args: [id, cleanUsername, displayName, pinHash, now],
  })

  const createdRes = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [id] })
  const token = await createSession(id)
  return {
    user: mapUserRow(createdRes.rows[0] as unknown as Record<string, InValue>),
    token,
    created: true,
  }
}

export async function updateUserSettings(
  userId: string,
  updates: { dailyGoal?: number; currentSurah?: number; refillHearts?: boolean; reminderHour?: number }
): Promise<UserProfile> {
  const db = await ensureSchema()
  const userRes = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [userId] })
  const user = userRes.rows[0] as unknown as Record<string, InValue> | undefined
  if (!user) throw new Error("User not found")

  const dailyGoal = updates.dailyGoal
    ? Math.min(500, Math.max(10, updates.dailyGoal))
    : Number(user.daily_goal || 50)
  const currentSurah = updates.currentSurah
    ? Math.min(114, Math.max(1, updates.currentSurah))
    : Number(user.current_surah || 1)
  const hearts = updates.refillHearts ? 5 : Number(user.hearts ?? 5)
  const reminderHour =
    updates.reminderHour !== undefined
      ? Math.min(23, Math.max(0, updates.reminderHour))
      : Number(user.reminder_hour ?? 8)

  await db.execute({
    sql: `UPDATE users SET daily_goal = ?, current_surah = ?, hearts = ?, reminder_hour = ? WHERE id = ?`,
    args: [dailyGoal, currentSurah, hearts, reminderHour, userId],
  })

  if (updates.reminderHour !== undefined) {
    await db.execute({
      sql: `UPDATE push_subscriptions SET reminder_hour = ? WHERE user_id = ?`,
      args: [reminderHour, userId],
    })
  }

  const updatedRes = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [userId] })
  return mapUserRow(updatedRes.rows[0] as unknown as Record<string, InValue>)
}

export async function recordAyahReview(params: {
  userId: string
  surahNumber: number
  ayahNumber: number
  mode: string
  quality: ReviewQuality
}): Promise<{
  user: UserProfile
  ayahState: AyahMemoryState
  xpEarned: number
  strengthAfter: number
}> {
  const db = await ensureSchema()
  const now = new Date()
  const today = toLocalDateString(now)
  const yesterday = yesterdayDateString(now)

  const tx = await db.transaction("write")
  try {
    const userRes = await tx.execute({
      sql: `SELECT * FROM users WHERE id = ?`,
      args: [params.userId],
    })
    const userRow = userRes.rows[0] as unknown as Record<string, InValue> | undefined
    if (!userRow) throw new Error("User not found")

    const existingRes = await tx.execute({
      sql: `SELECT * FROM ayah_progress WHERE user_id = ? AND surah_number = ? AND ayah_number = ?`,
      args: [params.userId, params.surahNumber, params.ayahNumber],
    })
    const existingRow = existingRes.rows[0] as unknown as Record<string, InValue> | undefined

    const currentState = existingRow
      ? mapAyahRow(existingRow)
      : createInitialAyahState(params.surahNumber, params.ayahNumber)

    const lastDate = userRow.last_study_date ? String(userRow.last_study_date) : null
    const prevStreak = Number(userRow.streak_days || 0)
    let nextStreak = prevStreak
    if (lastDate === today) {
      nextStreak = Math.max(1, prevStreak)
    } else if (lastDate === yesterday) {
      nextStreak = prevStreak + 1
    } else {
      nextStreak = 1
    }

    const { nextState, xpEarned, strengthAfter } = computeNextReview(
      currentState,
      params.quality,
      nextStreak,
      now
    )

    await tx.execute({
      sql: `INSERT INTO ayah_progress (
        user_id, surah_number, ayah_number, tier, ease_factor, interval_days,
        repetitions, lapses, half_life_days, last_reviewed_at, next_review_at, mastered
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, surah_number, ayah_number) DO UPDATE SET
        tier = excluded.tier,
        ease_factor = excluded.ease_factor,
        interval_days = excluded.interval_days,
        repetitions = excluded.repetitions,
        lapses = excluded.lapses,
        half_life_days = excluded.half_life_days,
        last_reviewed_at = excluded.last_reviewed_at,
        next_review_at = excluded.next_review_at,
        mastered = excluded.mastered`,
      args: [
        params.userId,
        nextState.surahNumber,
        nextState.ayahNumber,
        nextState.tier,
        nextState.easeFactor,
        nextState.intervalDays,
        nextState.repetitions,
        nextState.lapses,
        nextState.halfLifeDays,
        nextState.lastReviewedAt,
        nextState.nextReviewAt,
        nextState.mastered ? 1 : 0,
      ],
    })

    const prevDailyXp = lastDate === today ? Number(userRow.daily_xp || 0) : 0
    const nextDailyXp = prevDailyXp + xpEarned
    const nextTotalXp = Number(userRow.xp || 0) + xpEarned
    const nextLongest = Math.max(Number(userRow.longest_streak || 0), nextStreak)
    const currHearts = Number(userRow.hearts ?? 5)
    const nextHearts = params.quality === 0 ? Math.max(0, currHearts - 1) : Math.min(5, currHearts)

    await tx.execute({
      sql: `UPDATE users
            SET xp = ?, daily_xp = ?, streak_days = ?, longest_streak = ?,
                last_study_date = ?, hearts = ?, current_surah = ?
            WHERE id = ?`,
      args: [
        nextTotalXp,
        nextDailyXp,
        nextStreak,
        nextLongest,
        today,
        nextHearts,
        params.surahNumber,
        params.userId,
      ],
    })

    await tx.execute({
      sql: `INSERT INTO study_logs (user_id, surah_number, ayah_number, mode, quality, xp_earned, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        params.userId,
        params.surahNumber,
        params.ayahNumber,
        params.mode,
        params.quality,
        xpEarned,
        now.toISOString(),
      ],
    })

    const updatedUserRes = await tx.execute({
      sql: `SELECT * FROM users WHERE id = ?`,
      args: [params.userId],
    })

    await tx.commit()

    return {
      user: mapUserRow(updatedUserRes.rows[0] as unknown as Record<string, InValue>),
      ayahState: nextState,
      xpEarned,
      strengthAfter,
    }
  } catch (err) {
    await tx.rollback()
    throw err
  }
}

export async function setAyahMemorizedStatus(params: {
  userId: string
  surahNumber: number
  ayahNumber: number
  memorized: boolean
}): Promise<AyahMemoryState> {
  if (params.memorized) {
    const res = await recordAyahReview({
      userId: params.userId,
      surahNumber: params.surahNumber,
      ayahNumber: params.ayahNumber,
      mode: "full-surah-mark",
      quality: 3,
    })
    return res.ayahState
  }

  const db = await ensureSchema()
  await db.execute({
    sql: `DELETE FROM ayah_progress WHERE user_id = ? AND surah_number = ? AND ayah_number = ?`,
    args: [params.userId, params.surahNumber, params.ayahNumber],
  })

  return createInitialAyahState(params.surahNumber, params.ayahNumber)
}

export async function getUserDashboard(
  userId: string,
  targetSurahNumber?: number
): Promise<UserDashboardData> {
  const db = await ensureSchema()
  const userRes = await db.execute({ sql: `SELECT * FROM users WHERE id = ?`, args: [userId] })
  const userRow = userRes.rows[0] as unknown as Record<string, InValue> | undefined
  if (!userRow) throw new Error("User not found")

  const user = mapUserRow(userRow)
  const activeSurah = targetSurahNumber ?? user.currentSurah ?? 1

  const progressRes = await db.execute({
    sql: `SELECT * FROM ayah_progress WHERE user_id = ?`,
    args: [userId],
  })
  const states = progressRes.rows.map((r) => mapAyahRow(r as unknown as Record<string, InValue>))

  const now = new Date()
  const nowMs = now.getTime()

  let sabaqCount = 0
  let sabqiCount = 0
  let manzilCount = 0
  let masteredCount = 0
  let dueCount = 0

  const surahBuckets = new Map<
    number,
    { started: number; memorized: number; mastered: number; due: number; strengthSum: number }
  >()
  const ayahStatesForCurrentSurah: Record<number, AyahMemoryState & { strength: number }> = {}

  for (const st of states) {
    const strength = computeMemoryStrength(st, now)
    const isDue = !st.nextReviewAt || new Date(st.nextReviewAt).getTime() <= nowMs

    if (st.tier === "sabaq") sabaqCount++
    else if (st.tier === "sabqi") sabqiCount++
    else if (st.tier === "manzil") manzilCount++
    if (st.mastered) masteredCount++
    if (isDue) dueCount++

    if (st.surahNumber === activeSurah) {
      ayahStatesForCurrentSurah[st.ayahNumber] = { ...st, strength }
    }

    const bucket = surahBuckets.get(st.surahNumber) || {
      started: 0,
      memorized: 0,
      mastered: 0,
      due: 0,
      strengthSum: 0,
    }
    bucket.started++
    if (st.repetitions >= 1) bucket.memorized++
    if (st.mastered) bucket.mastered++
    if (isDue) bucket.due++
    bucket.strengthSum += strength
    surahBuckets.set(st.surahNumber, bucket)
  }

  const surahMastery: Record<number, SurahMasterySummary> = {}
  for (const [surahNum, b] of surahBuckets.entries()) {
    const info = getSurahByNumber(surahNum)
    surahMastery[surahNum] = {
      surahNumber: surahNum,
      totalAyahs: info?.numberOfAyahs ?? b.started,
      startedAyahs: b.started,
      memorizedAyahs: b.memorized,
      masteredAyahs: b.mastered,
      dueAyahs: b.due,
      avgStrength: b.started > 0 ? Math.round(b.strengthSum / b.started) : 0,
    }
  }

  const totalReviewsRes = await db.execute({
    sql: `SELECT COUNT(*) as cnt FROM study_logs WHERE user_id = ?`,
    args: [userId],
  })
  const totalReviews = Number((totalReviewsRes.rows[0] as unknown as { cnt: number })?.cnt || 0)

  const activeSurahInfo = getSurahByNumber(activeSurah)
  const dailyQueue = buildDailyHifzQueue(
    states,
    activeSurah,
    activeSurahInfo?.numberOfAyahs ?? 7,
    { maxItems: 12, maxNewSabaq: 4, now }
  )

  return {
    user,
    stats: {
      sabaqCount,
      sabqiCount,
      manzilCount,
      masteredCount,
      dueCount,
      totalReviews,
    },
    surahMastery,
    dailyQueue,
    ayahStatesForCurrentSurah,
  }
}

// ==========================================
// Friends & Weekly Leaderboard (Turso/SQLite)
// ==========================================

export async function addFriendByInvite(userId: string, inviterId: string): Promise<void> {
  if (userId === inviterId) return
  const db = await ensureSchema()
  const target = await db.execute({ sql: `SELECT id FROM users WHERE id = ?`, args: [inviterId] })
  if (target.rows.length === 0) throw new Error("Invite link is invalid or expired.")

  const now = new Date().toISOString()
  await db.execute({
    sql: `INSERT INTO friendships (user_id, friend_id, status, created_at)
          VALUES (?, ?, 'accepted', ?)
          ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted'`,
    args: [userId, inviterId, now],
  })
  await db.execute({
    sql: `INSERT INTO friendships (user_id, friend_id, status, created_at)
          VALUES (?, ?, 'accepted', ?)
          ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted'`,
    args: [inviterId, userId, now],
  })
}

export async function sendFriendRequest(
  userId: string,
  targetUsername: string
): Promise<{ status: "accepted" | "pending" }> {
  const db = await ensureSchema()
  const clean = targetUsername.trim().replace(/^@/, "").toLowerCase()
  const targetRes = await db.execute({
    sql: `SELECT id FROM users WHERE username = ?`,
    args: [clean],
  })
  const targetId = targetRes.rows[0]?.id ? String(targetRes.rows[0].id) : null
  if (!targetId) throw new Error(`User @${clean} not found.`)
  if (targetId === userId) throw new Error("You cannot add yourself as a friend.")

  const reverseRes = await db.execute({
    sql: `SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?`,
    args: [targetId, userId],
  })
  const now = new Date().toISOString()

  if (reverseRes.rows.length > 0) {
    // Auto-accept mutual request
    await db.execute({
      sql: `UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`,
      args: [targetId, userId],
    })
    await db.execute({
      sql: `INSERT INTO friendships (user_id, friend_id, status, created_at)
            VALUES (?, ?, 'accepted', ?)
            ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted'`,
      args: [userId, targetId, now],
    })
    return { status: "accepted" }
  }

  await db.execute({
    sql: `INSERT INTO friendships (user_id, friend_id, status, created_at)
          VALUES (?, ?, 'pending', ?)
          ON CONFLICT(user_id, friend_id) DO NOTHING`,
    args: [userId, targetId, now],
  })
  return { status: "pending" }
}

export async function respondToFriendRequest(
  userId: string,
  requesterId: string,
  accept: boolean
): Promise<void> {
  const db = await ensureSchema()
  if (!accept) {
    await db.execute({
      sql: `DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'pending'`,
      args: [requesterId, userId],
    })
    return
  }

  const now = new Date().toISOString()
  await db.execute({
    sql: `UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`,
    args: [requesterId, userId],
  })
  await db.execute({
    sql: `INSERT INTO friendships (user_id, friend_id, status, created_at)
          VALUES (?, ?, 'accepted', ?)
          ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted'`,
    args: [userId, requesterId, now],
  })
}

export async function removeFriend(userId: string, friendId: string): Promise<void> {
  const db = await ensureSchema()
  await db.execute({
    sql: `DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`,
    args: [userId, friendId, friendId, userId],
  })
}

async function getWeeklyXpMap(db: Client, userIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  if (userIds.length === 0) return map
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const placeholders = userIds.map(() => "?").join(",")
  const res = await db.execute({
    sql: `SELECT user_id, COALESCE(SUM(xp_earned), 0) as weekly_xp
          FROM study_logs
          WHERE user_id IN (${placeholders}) AND created_at >= ?
          GROUP BY user_id`,
    args: [...userIds, sevenDaysAgo],
  })
  for (const row of res.rows) {
    map.set(String(row.user_id), Number(row.weekly_xp || 0))
  }
  return map
}

export async function getFriendsDashboard(userId: string): Promise<FriendsDashboardData> {
  const db = await ensureSchema()
  const today = toLocalDateString()

  const friendsRes = await db.execute({
    sql: `SELECT u.*, EXISTS(SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id) as has_push
          FROM friendships f
          JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = ? AND f.status = 'accepted'`,
    args: [userId],
  })

  const selfRes = await db.execute({
    sql: `SELECT u.*, EXISTS(SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id) as has_push
          FROM users u WHERE u.id = ?`,
    args: [userId],
  })

  const incomingRes = await db.execute({
    sql: `SELECT u.id, u.username, u.display_name, f.created_at
          FROM friendships f
          JOIN users u ON u.id = f.user_id
          WHERE f.friend_id = ? AND f.status = 'pending'`,
    args: [userId],
  })

  const outgoingRes = await db.execute({
    sql: `SELECT u.id, u.username, u.display_name, f.created_at
          FROM friendships f
          JOIN users u ON u.id = f.friend_id
          WHERE f.user_id = ? AND f.status = 'pending'`,
    args: [userId],
  })

  const allUserIds = [
    userId,
    ...friendsRes.rows.map((r) => String(r.id)),
  ]
  const weeklyMap = await getWeeklyXpMap(db, allUserIds)

  const toFriendSummary = (row: Record<string, InValue>, isSelf = false): FriendSummary => {
    const id = String(row.id)
    const lastDate = row.last_study_date ? String(row.last_study_date) : null
    return {
      id,
      username: String(row.username),
      displayName: String(row.display_name),
      xp: Number(row.xp || 0),
      dailyXp: lastDate === today ? Number(row.daily_xp || 0) : 0,
      dailyGoal: Number(row.daily_goal || 50),
      streakDays: Number(row.streak_days || 0),
      weeklyXp: weeklyMap.get(id) ?? 0,
      hasPush: Boolean(row.has_push),
      isSelf,
    }
  }

  const friends = friendsRes.rows.map((r) =>
    toFriendSummary(r as unknown as Record<string, InValue>, false)
  )
  const selfSummary = selfRes.rows[0]
    ? toFriendSummary(selfRes.rows[0] as unknown as Record<string, InValue>, true)
    : null

  const leaderboard = [...(selfSummary ? [selfSummary] : []), ...friends].sort(
    (a, b) => b.weeklyXp - a.weeklyXp || b.xp - a.xp
  )

  return {
    friends,
    incomingRequests: incomingRes.rows.map((r) => ({
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: String(r.created_at),
    })),
    outgoingRequests: outgoingRes.rows.map((r) => ({
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: String(r.created_at),
    })),
    leaderboard,
  }
}

// ==========================================
// PWA Web Push Subscriptions
// ==========================================

export async function savePushSubscription(params: {
  userId: string
  endpoint: string
  p256dh: string
  auth: string
  reminderHour: number
}): Promise<void> {
  const db = await ensureSchema()
  const now = new Date().toISOString()
  await db.execute({
    sql: `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, reminder_hour, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(endpoint) DO UPDATE SET
            user_id = excluded.user_id,
            p256dh = excluded.p256dh,
            auth = excluded.auth,
            reminder_hour = excluded.reminder_hour`,
    args: [params.endpoint, params.userId, params.p256dh, params.auth, params.reminderHour, now],
  })
  await db.execute({
    sql: `UPDATE users SET reminder_hour = ? WHERE id = ?`,
    args: [params.reminderHour, params.userId],
  })
}

export async function removePushSubscription(userId: string, endpoint?: string): Promise<void> {
  const db = await ensureSchema()
  if (endpoint) {
    await db.execute({
      sql: `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`,
      args: [userId, endpoint],
    })
  } else {
    await db.execute({
      sql: `DELETE FROM push_subscriptions WHERE user_id = ?`,
      args: [userId],
    })
  }
}

export async function getUserPushSubscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
  const db = await ensureSchema()
  const res = await db.execute({
    sql: `SELECT * FROM push_subscriptions WHERE user_id = ?`,
    args: [userId],
  })
  return res.rows.map((r) => ({
    endpoint: String(r.endpoint),
    userId: String(r.user_id),
    p256dh: String(r.p256dh),
    auth: String(r.auth),
    reminderHour: Number(r.reminder_hour ?? 8),
    lastNotifiedDate: r.last_notified_date ? String(r.last_notified_date) : null,
  }))
}

export async function getDuePushSubscriptions(
  hour: number,
  todayStr: string
): Promise<Array<PushSubscriptionRecord & { displayName: string; streakDays: number; dueCount: number }>> {
  const db = await ensureSchema()
  const nowIso = new Date().toISOString()
  const res = await db.execute({
    sql: `SELECT p.*, u.display_name, u.streak_days,
            (SELECT COUNT(*) FROM ayah_progress ap
             WHERE ap.user_id = u.id AND (ap.next_review_at IS NULL OR ap.next_review_at <= ?)) as due_count
          FROM push_subscriptions p
          JOIN users u ON u.id = p.user_id
          WHERE p.reminder_hour = ?
            AND (p.last_notified_date IS NULL OR p.last_notified_date != ?)`,
    args: [nowIso, hour, todayStr],
  })
  return res.rows.map((r) => ({
    endpoint: String(r.endpoint),
    userId: String(r.user_id),
    p256dh: String(r.p256dh),
    auth: String(r.auth),
    reminderHour: Number(r.reminder_hour ?? 8),
    lastNotifiedDate: r.last_notified_date ? String(r.last_notified_date) : null,
    displayName: String(r.display_name),
    streakDays: Number(r.streak_days || 0),
    dueCount: Number(r.due_count || 0),
  }))
}

export async function markPushNotified(endpoint: string, todayStr: string): Promise<void> {
  const db = await ensureSchema()
  await db.execute({
    sql: `UPDATE push_subscriptions SET last_notified_date = ? WHERE endpoint = ?`,
    args: [todayStr, endpoint],
  })
}
