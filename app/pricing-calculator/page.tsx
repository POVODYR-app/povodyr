'use client'

import { useState, useMemo, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import { accessReason } from '../../lib/access'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

export default function PricingCalculatorPage() {
  const router = useRouter()
  const [hasAccess, setHasAccess] = useState<boolean | null>(null)
  const [checking, setChecking] = useState(true)

  const [artworkName, setArtworkName] = useState('')
  const [materials, setMaterials] = useState('0')
  const [laborHours, setLaborHours] = useState('0')
  const [hourlyRate, setHourlyRate] = useState('0')
  const [overhead, setOverhead] = useState('0')
  const [profitMargin, setProfitMargin] = useState('15')
  const [saleMethod, setSaleMethod] = useState<'direct' | 'gallery'>('gallery')
  const [galleryCommission, setGalleryCommission] = useState('50')
  const [currency, setCurrency] = useState<'UAH' | 'USD' | 'EUR'>('UAH')

  const [openTip, setOpenTip] = useState<string | null>(null)

  useEffect(() => {
    async function checkAccess() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        router.push('/login')
        return
      }

      const { data: profile, error } = await supabase
  .from('profiles')
  .select('billing_exempt, subscription_status, subscription_end, created_at')
  .eq('id', user.id)
  .single()

console.log('Calculator access check:', { profile, error, userId: user.id })

const reason = accessReason({
  billing_exempt: !!profile?.billing_exempt,
  subscription_status: profile?.subscription_status,
  subscription_end: profile?.subscription_end,
  created_at: profile?.created_at || user.created_at,
})

console.log('Access reason:', reason)

// Постійний повний доступ для розробника (Vanda Orlova)
const isDeveloper = user.id === 'ab434112-e337-4775-8326-55ed267c6032'
setHasAccess(reason !== 'locked' || isDeveloper)
      setChecking(false)
    }
    checkAccess()
  }, [router])

  const calc = useMemo(() => {
    const mat = parseFloat(materials) || 0
    const hours = parseFloat(laborHours) || 0
    const rate = parseFloat(hourlyRate) || 0
    const ov = parseFloat(overhead) || 0
    const margin = Math.min(99, Math.max(0, parseFloat(profitMargin) || 0)) / 100
    const comm = saleMethod === 'gallery' ? Math.min(99, Math.max(0, parseFloat(galleryCommission) || 0)) / 100 : 0

    const labor = hours * rate
    const productionCosts = mat + labor + ov

    const artistShareRaw = margin >= 1 ? 0 : productionCosts / (1 - margin)
    const artistShare = Math.round(artistShareRaw * 100) / 100

    const retailRaw = comm >= 1 ? 0 : artistShare / (1 - comm)
    const suggestedRetail = Math.round(retailRaw * 100) / 100

    const businessProfit = Math.round((artistShare - productionCosts) * 100) / 100
    const galleryShare = saleMethod === 'gallery' ? Math.round((suggestedRetail - artistShare) * 100) / 100 : 0

    return {
      labor,
      productionCosts,
      artistShare,
      suggestedRetail,
      businessProfit,
      galleryShare,
      marginPercent: Math.round(margin * 100),
      commissionPercent: Math.round(comm * 100),
    }
  }, [materials, laborHours, hourlyRate, overhead, profitMargin, saleMethod, galleryCommission])

  const currencySymbol = currency === 'UAH' ? '₴' : currency === 'USD' ? '$' : '€'

  const format = (n: number) =>
    n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currencySymbol

  const Tip = ({ id, children }: { id: string; children: React.ReactNode }) => (
    <div style={{ marginTop: 6 }}>
      <button
        type="button"
        onClick={() => setOpenTip(openTip === id ? null : id)}
        style={{ background: 'none', border: 'none', color: '#38bdf8', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
      >
        {openTip === id ? 'Сховати підказку' : 'Показати підказку / приклад'}
      </button>
      {openTip === id && (
        <div style={{ marginTop: 8, padding: 10, backgroundColor: '#0f172a', borderRadius: 8, fontSize: 13, color: '#cbd5e1', lineHeight: 1.5 }}>
          {children}
        </div>
      )}
    </div>
  )

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        Перевірка доступу...
      </div>
    )
  }

  if (hasAccess === false) {
    const subscribeUrl = process.env.NEXT_PUBLIC_SUBSCRIBE_URL || 'https://secure.wayforpay.com/sub/povodyr.com'
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', padding: '40px 16px', fontFamily: 'sans-serif' }}>
        <div style={{ maxWidth: 520, margin: '0 auto', textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, marginBottom: 16 }}>Калькулятор вартості картин</h1>
          <p style={{ fontSize: 15, color: '#cbd5e1', marginBottom: 24, lineHeight: 1.5 }}>
            Калькулятор вартості картин доступний з активною підпискою або під час пробного періоду.
          </p>
          <a
            href={subscribeUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-block', backgroundColor: '#16a34a', color: '#fff', textDecoration: 'none', borderRadius: 10, padding: '12px 20px', fontWeight: 700 }}
          >
            Оформити підписку
          </a>
          <div style={{ marginTop: 20 }}>
            <button
              onClick={() => router.push('/dashboard')}
              style={{ backgroundColor: '#334155', color: '#fff', border: 'none', padding: '10px 16px', borderRadius: 8, cursor: 'pointer' }}
            >
              ← Назад на дашборд
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', padding: '24px 16px', fontFamily: 'sans-serif' }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>Калькулятор вартості картин</h1>
          <button
            onClick={() => router.push('/dashboard')}
            style={{ backgroundColor: '#334155', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
          >
            ← Назад
          </button>
        </div>

        <p style={{ color: '#94a3b8', fontSize: 14, marginBottom: 8 }}>
          Розрахунок на основі методу Art Fine Nation — Першої української мистецької агенції.
        </p>
        <p style={{ color: '#cbd5e1', fontSize: 13, marginBottom: 24, lineHeight: 1.5 }}>
          Це економічно обґрунтована стартова ціна на основі ваших витрат і бажаного прибутку. Вона не враховує художню цінність, рівень автора, попит чи репутацію на ринку — це лише основа, від якої можна відштовхуватися.
        </p>

        {/* Currency */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 8, color: '#38bdf8' }}>Валюта</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['UAH', 'USD', 'EUR'] as const).map((c) => (
              <button
                key={c}
                onClick={() => setCurrency(c)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: '1px solid #334155',
                  backgroundColor: currency === c ? '#16a34a' : '#1e293b',
                  color: '#fff',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Artwork name */}
        <div style={{ marginBottom: 24 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Назва твору (необов’язково)</label>
          <input
            value={artworkName}
            onChange={(e) => setArtworkName(e.target.value)}
            placeholder="Наприклад: Весняний пейзаж"
            style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff', fontSize: 14 }}
          />
        </div>

        {/* Крок 1 */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>Крок 1. Скільки коштувало створення картини?</h2>
          <p style={{ fontSize: 13, color: '#cbd5e1', margin: '0 0 16px 0' }}>
            Тут збираємо всі прямі витрати на цей конкретний твір.
          </p>

          <div style={{ marginBottom: 14 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Матеріали та оформлення</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={materials}
              onChange={(e) => setMaterials(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <Tip id="materials">
              Враховуйте фарби, полотно / папір, ґрунтовку, лак, раму, паспарту, доставку матеріалів тощо. Якщо щось купували на кілька робіт — поділіть вартість пропорційно.
            </Tip>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Години роботи</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={laborHours}
                onChange={(e) => setLaborHours(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Вартість однієї години</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
              />
            </div>
          </div>
          <Tip id="rate">
            Це не «зарплата», а сума, яку ви хочете отримати за свою працю над цією картиною.<br /><br />
            <strong>Як визначити:</strong><br />
            • Початківець: орієнтуйтесь на 150–300 ₴/год (або еквівалент у іншій валюті).<br />
            • Середній рівень: 300–600 ₴/год.<br />
            • Досвідчений: від 600 ₴/год і вище.<br /><br />
            Включайте час на ескізи, підготовку полотна, пошук ідей і саму роботу. Якщо не впевнені — почніть з нижньої межі і коригуйте пізніше.
          </Tip>

          <div style={{ marginBottom: 14, marginTop: 12 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Інші витрати на створення (накладні)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={overhead}
              onChange={(e) => setOverhead(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <Tip id="overhead">
              Це частина ваших постійних витрат, яку логічно віднести на цю роботу.<br /><br />
              <strong>Приклади:</strong> оренда студії (або частина домашніх витрат, якщо працюєте вдома), електрика, інтернет, підписки на програми, інструменти, страховка.<br /><br />
              <strong>Як рахувати:</strong> візьміть місячні витрати і поділіть на кількість робіт, які зазвичай створюєте за місяць. Якщо за місяць зробили 1 роботу — можна віднести більшу частину. Якщо працюєте вдома і витрати мінімальні — можна поставити 0 або невелику суму.
            </Tip>
          </div>

          <div style={{ padding: 12, backgroundColor: '#0f172a', borderRadius: 8, fontWeight: 700 }}>
            Загальні витрати на створення: {format(calc.productionCosts)}
            <div style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginTop: 4 }}>
              матеріали + праця {format(calc.labor)} + інші витрати
            </div>
          </div>
        </div>

        {/* Крок 2 */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>Крок 2. Скільки ви хочете заробити?</h2>
          <p style={{ fontSize: 13, color: '#cbd5e1', margin: '0 0 12px 0' }}>
            Оплата вашої праці вже врахована вище. Тут — додатковий прибуток, який залишається після покриття всіх витрат і оплати вашого часу.
          </p>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Бажаний прибуток (%)</label>
            <input
              type="number"
              min="0"
              max="99"
              step="1"
              value={profitMargin}
              onChange={(e) => setProfitMargin(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <Tip id="margin">
              Це відсоток, який ви хочете отримати понад покриття витрат і оплату своєї праці.<br /><br />
              <strong>Орієнтири:</strong><br />
              • 10–15% — обережний старт, коли тільки починаєте системно продавати.<br />
              • 20–30% — комфортніший варіант, коли вже є досвід і стабільні продажі.<br /><br />
              Не обов’язково ставити високу цифру одразу. Краще почати з 10–15% і коригувати, коли побачите, як реагує ринок.
            </Tip>
          </div>

          <div style={{ padding: 12, backgroundColor: '#0f172a', borderRadius: 8, fontWeight: 700 }}>
            Сума, яку має отримати художник: {format(calc.artistShare)}
            <div style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginTop: 4 }}>
              це покриває всі витрати + оплату вашої праці + бажаний прибуток
            </div>
          </div>
        </div>

        {/* Крок 3 */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>Крок 3. Як плануєте продавати?</h2>

          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => setSaleMethod('direct')}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: 8,
                border: '1px solid #334155',
                backgroundColor: saleMethod === 'direct' ? '#16a34a' : '#0f172a',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Самостійно
            </button>
            <button
              type="button"
              onClick={() => setSaleMethod('gallery')}
              style={{
                flex: 1,
                padding: '10px',
                borderRadius: 8,
                border: '1px solid #334155',
                backgroundColor: saleMethod === 'gallery' ? '#16a34a' : '#0f172a',
                color: '#fff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Через галерею
            </button>
          </div>

          {saleMethod === 'gallery' && (
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Комісія галереї (%)</label>
              <input
                type="number"
                min="0"
                max="99"
                step="1"
                value={galleryCommission}
                onChange={(e) => setGalleryCommission(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
              />
              <Tip id="commission">
                Зазвичай галереї беруть 30–50%. 50% — найпоширеніший варіант. Перевірте вашу конкретну угоду — комісія може бути іншою.
              </Tip>
            </div>
          )}

          {saleMethod === 'direct' && (
            <p style={{ fontSize: 13, color: '#cbd5e1', margin: '8px 0 0 0' }}>
              При самостійному продажі ви отримуєте повну суму, але самі покриваєте витрати на продаж (ярмарки, доставка, реклама, час на спілкування з покупцями).
            </p>
          )}
        </div>

        {/* Крок 4 — Результат */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>Крок 4. Ваша рекомендована ціна</h2>

          <div style={{ padding: 14, backgroundColor: '#052e16', borderRadius: 8, fontWeight: 700, color: '#86efac', fontSize: 18, marginBottom: 12 }}>
            {saleMethod === 'gallery' ? 'Рекомендована роздрібна ціна:' : 'Рекомендована ціна для прямого продажу:'} {format(calc.suggestedRetail)}
          </div>

          <div style={{ fontSize: 14, lineHeight: 1.6 }}>
            <div>Сума, яку отримає художник: <strong>{format(calc.artistShare)}</strong></div>
            <div>З них прибуток (після витрат і оплати праці): <strong>{format(calc.businessProfit)}</strong></div>
            {saleMethod === 'gallery' && (
              <div>Сума, яку отримає галерея: <strong>{format(calc.galleryShare)}</strong></div>
            )}
          </div>

          <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 12, marginBottom: 0 }}>
            Це стартова точка. Перевірте, що реально підтримує ринок у вашому сегменті, і враховуйте свою угоду з галереєю (якщо вона є).
          </p>
        </div>

        <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 8 }}>
          Розрахунок на основі методу Art Fine Nation — Першої української мистецької агенції.
        </div>
      </div>
    </div>
  )
}
