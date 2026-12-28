import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { planFromAmount } from '../../../../lib/access'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

function addMonths(date: Date, months: number) {
  const next = new Date(date.getTime())
  next.setMonth(next.getMonth() + months)
  return next
}

export async function POST(request: Request) {
  try {
    const auth = request.headers.get('authorization') || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: userData, error: userError } = await supabase.auth.getUser(token)
    const user = userData?.user
    if (userError || !user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const email = user.email.trim().toLowerCase()

    const { data: events, error: eventsError } = await supabase
      .from('payment_events')
      .select('*')
      .ilike('client_email', email)
      .eq('transaction_status', 'Approved')
      .order('created_at', { ascending: false })
      .limit(5)

    if (eventsError) {
      console.error('[link-payment] failed to read events', eventsError)
      return NextResponse.json({ error: 'Failed to read payments' }, { status: 500 })
    }

    const event = (events || []).find((row) => row?.amount)
    if (!event) {
      return NextResponse.json({ linked: false, reason: 'no_payment' })
    }

    const plan = planFromAmount(event.amount)
    const now = new Date()

    const { data: existing } = await supabase
      .from('profiles')
      .select('id, subscription_end, wayforpay_order_ref')
      .eq('id', user.id)
      .maybeSingle()

    const already = existing?.wayforpay_order_ref && existing.wayforpay_order_ref === event.order_reference
    if (already && existing?.subscription_end) {
      return NextResponse.json({ linked: true, already: true })
    }

    const currentEnd = existing?.subscription_end ? new Date(existing.subscription_end) : null
    const base = currentEnd && currentEnd > now ? currentEnd : now
    const end = addMonths(base, plan.months)

    const payload = {
      id: user.id,
      email,
      subscription_status: 'active',
      subscription_end: end.toISOString(),
      grace_until: null,
      wayforpay_order_ref: event.order_reference || null,
      subscription_plan: plan.label,
    }

    const { error: upsertError } = await supabase.from('profiles').upsert(payload)
    if (upsertError) {
      console.error('[link-payment] upsert failed', upsertError)
      return NextResponse.json({ error: 'Failed to apply subscription' }, { status: 500 })
    }

    return NextResponse.json({
      linked: true,
      plan: plan.label,
      subscription_end: end.toISOString(),
    })
  } catch (err: any) {
    console.error('[link-payment] error', err)
    return NextResponse.json({ error: err.message || 'Failed' }, { status: 500 })
  }
}
