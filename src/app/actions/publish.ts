'use server'

import { Duration, ms } from '@/lib/duration'
import { Daytona } from '@daytonaio/sdk'
import { kv } from '@vercel/kv'
import { customAlphabet } from 'nanoid'

const nanoid = customAlphabet('1234567890abcdef', 7)

export async function publish(
  url: string,
  sbxId: string,
  duration: Duration,
  teamID: string | undefined,
  accessToken: string | undefined,
) {
  const parsedUrl = new URL(url)
  // Daytona preview URLs typically contain 'daytona.io' or 'sandbox'
  if (!parsedUrl.hostname.includes('daytona.io') && !parsedUrl.hostname.includes('sandbox')) {
    throw new Error('URL must be a Daytona sandbox preview URL')
  }

  const expiration = ms(duration)
  if (expiration > ms('24h')) {
    throw new Error('Expiration must be 24 hours or less')
  }

  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    throw new Error('Missing DAYTONA_API_KEY')
  }

  const daytona = new Daytona({ apiKey, organizationId, apiUrl })
  const sandbox = await daytona.get(sbxId)
  if (!sandbox) {
    throw new Error(`Sandbox ${sbxId} not found`)
  }

  // Convert expiration from ms to minutes for auto-delete interval
  const minutes = Math.ceil(expiration / (1000 * 60))
  await sandbox.setAutoDeleteInterval(minutes)

  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    const id = nanoid()
    await kv.set(`fragment:${id}`, url, { px: expiration })

    return {
      url: process.env.NEXT_PUBLIC_SITE_URL
        ? `https://${process.env.NEXT_PUBLIC_SITE_URL}/s/${id}`
        : `/s/${id}`,
    }
  }

  return {
    url,
  }
}
