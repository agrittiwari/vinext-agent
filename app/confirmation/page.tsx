'use client'

import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'

export default function ConfirmationPage() {
  const searchParams = useSearchParams()
  const checkoutId = searchParams.get('checkout_id')
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    if (!checkoutId) {
      setStatus('error')
      return
    }
    // Optionally, you can poll for checkout status using Polar SDK
    setStatus('success')
  }, [checkoutId])

  return (
    <div className="flex flex-col items-center justify-center min-h-screen">
      <h1 className="text-2xl font-bold mb-4">Payment Successful</h1>
      {status === 'loading' && <p>Processing your payment...</p>}
      {status === 'success' && (
        <>
          <p>Thank you for your purchase!</p>
          {checkoutId && <p className="text-sm text-muted-foreground">Checkout ID: {checkoutId}</p>}
        </>
      )}
      {status === 'error' && (
        <p className="text-red-500">Invalid checkout session.</p>
      )}
    </div>
  )
}