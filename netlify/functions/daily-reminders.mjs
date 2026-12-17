export const config = {
  schedule: "0 * * * *",
}

export default async function handler() {
  const siteUrl = process.env.URL || process.env.DEPLOY_PRIME_URL
  if (!siteUrl) {
    return new Response("Missing URL env var", { status: 200 })
  }

  const headers = {}
  if (process.env.CRON_SECRET) {
    headers["authorization"] = `Bearer ${process.env.CRON_SECRET}`
  }

  const res = await fetch(`${siteUrl}/api/notifications?cron=1`, { headers })
  const text = await res.text()
  return new Response(text, { status: res.status })
}
