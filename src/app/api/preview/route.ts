import { Daytona } from '@daytonaio/sdk'

export const maxDuration = 30

export async function POST(req: Request) {
  const { sbxId, port = 80, duration = 86400 }: { sbxId: string; port?: number; duration?: number } = await req.json()

  if (!sbxId) {
    return new Response(
      JSON.stringify({ error: 'Missing sbxId' }),
      { status: 400 }
    )
  }

  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'Missing DAYTONA_API_KEY' }),
      { status: 500 }
    )
  }

  const daytona = new Daytona({ apiKey, organizationId, apiUrl })

  try {
    // Use the get method to retrieve the sandbox by ID
    const sandbox = await daytona.get(sbxId)
    
    // Ensure the sandbox is started
    await sandbox.start()
    
    // Get a signed preview URL for the specified port and duration
    const signed = await sandbox.getSignedPreviewUrl(port, duration)
    
    return new Response(
      JSON.stringify({
        url: signed.url,
        sbxId: sandbox.id,
      })
    )
  } catch (error: any) {
    console.error('Failed to get preview URL:', error)
    return new Response(
      JSON.stringify({ error: error.message || 'Failed to get preview URL' }),
      { status: 500 }
    )
  }
}