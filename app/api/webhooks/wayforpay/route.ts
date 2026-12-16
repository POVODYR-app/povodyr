import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { planFromAmount, GRACE_DAYS } from '../../../../lib/access'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

const MERCHANT_SECRET = process.env.WAYFORPAY_SECRET_KEY || ''

function hmac(value: string) {
  return crypto.createHmac('md5', MERCHANT_SECRET).update(value, 'utf8').digest('hex')
}

function verifyIncoming(data: any) {
  if (!MERCHANT_SECRET) return false
  const parts = [
    data.merchantAccount,
    data.orderReference,
    data.amount,
    data.currency,
    data.authCode,
    data.cardPan,
    data.transactionStatus,
    data.reasonCode,
  ].map((v) => (v === undefined || v === null ? '' : String(v)))
  const expected = hmac(parts.join(';'))
  const got = String(data.merchantSignature || '')
  return expected.toLowerCase() === got.toLowerCase()
}

function addMonths(date: Date, months: number) {
  const next = new Date(date.getTime())
  next.setMonth(next.getMonth() + months)
  return next
}

async function findUser(data: any) {
  const email = String(data.clientEmail || data.email || '').trim().toLowerCase()

  if (email) {
    const { data: byEmail } = await supabase
      .from('profiles')
      .select('id, email, subscription_end, billing_exempt, wayforpay_order_ref, subscription_status')
      .ilike('email', email)
      .maybeSingle()
    if (byEmail) return byEmail

    const { data: usersData } = await supabase.auth.admin.listUsers({ perPage: 1000 })
    const authUser = (usersData?.users || []).find(
      (u) => String(u.email || '').toLowerCase() === email
    )
    if (authUser) {
      const { data: byAuthId } = await supabase
        .from('profiles')
        .select('id, email, subscription_end, billing_exempt, wayforpay_order_ref, subscription_status')
        .eq('id', authUser.id)
        .maybeSingle()
      if (byAuthId) {
        await supabase.from('profiles').update({ email }).eq('id', byAuthId.id)
        return byAuthId
      }
    }
  }

  const ref = String(data.orderReference || '')
  const m = ref.match(/^SUB-([0-9a-f-]{36})-/i)
  if (m) {
    const { data: byId } = await supabase
      .from('profiles')
      .select('id, email, subscription_end, billing_exempt, wayforpay_order_ref, subscription_status')
      .eq('id', m[1])
      .maybeSingle()
    if (byId) return byId
  }

  return null
}

async function logPaymentEvent(payload: any) {
  try {
    await supabase.from('payment_events').insert({
      order_reference: String(payload.orderReference || ''),
      transaction_status: String(payload.transactionStatus || ''),
      amount: Number(payload.amount) || null,
      currency: String(payload.currency || ''),
      client_email: String(payload.clientEmail || payload.email || ''),
      raw: payload,
      created_at: new Date().toISOString(),
    })
  } catch (e) {
    console.error('[wayforpay] failed to log payment event', e)
  }
}

export async function POST(request: Request) {
  try {
    const raw = await request.text()
    let data: any = {}
    try {
      data = JSON.parse(raw)
    } catch {
      const params = new URLSearchParams(raw)
      params.forEach((v, k) => {
        data[k] = v
      })
    }

    if (data.merchantSignature && !verifyIncoming(data)) {
      console.error('[wayforpay] invalid signature', data.orderReference)
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
    }

    // Логуємо кожну подію (навіть якщо далі щось піде не так)
    await logPaymentEvent(data)

    const status = String(data.transactionStatus || '')
    const orderReference = String(data.orderReference || '')
    const user = await findUser(data)

    if (user && status === 'Approved') {
      const alreadyApplied = user.wayforpay_order_ref && user.wayforpay_order_ref === orderReference
      if (!alreadyApplied) {
        const plan = planFromAmount(data.amount)
        const now = new Date()
        const currentEnd = user.subscription_end ? new Date(user.subscription_end) : null
        const base = currentEnd && currentEnd > now ? currentEnd : now
        const end = addMonths(base, plan.months)

        const { error: updateError } = await supabase
          .from('profiles')
          .update({
            subscription_status: 'active',
            subscription_end: end.toISOString(),
            grace_until: null,
            wayforpay_rec_token: data.recToken || null,
            wayforpay_order_ref: orderReference || null,
            subscription_plan: plan.label,
          })
          .eq('id', user.id)

        if (updateError) {
          console.error('[wayforpay] failed to update profile after Approved', {
            userId: user.id,
            orderReference,
            error: updateError.message,
          })
          // Повертаємо 500, щоб WayForPay повторив
          return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 })
        }
      }
    }

    if (user && ['Declined', 'Expired', 'Refunded', 'Voided', 'Reasoned'].includes(status)) {
      const grace = new Date()
      grace.setDate(grace.getDate() + GRACE_DAYS)
      await supabase
        .from('profiles')
        .update({
          subscription_status: 'past_due',
          grace_until: grace.toISOString(),
        })
        .eq('id', user.id)
    }

    const time = Math.floor(Date.now() / 1000)
    const signature = hmac(`${orderReference};ACCEPT;${time}`)

    return NextResponse.json({
      orderReference,
      status: 'ACCEPT',
      time,
      signature,
    })
  } catch (err: any) {
    console.error('WayForPay webhook error', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({ ok: true })
}
