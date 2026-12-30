'use client'

import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'

export default function PricingCalculatorPage() {
  const router = useRouter()

  const [artworkName, setArtworkName] = useState('')
  const [materials, setMaterials] = useState('0')
  const [laborHours, setLaborHours] = useState('0')
  const [hourlyRate, setHourlyRate] = useState('0')
  const [overhead, setOverhead] = useState('0')
  const [profitMargin, setProfitMargin] = useState('15')
  const [galleryCommission, setGalleryCommission] = useState('50')
  const [currency, setCurrency] = useState<'UAH' | 'USD' | 'EUR'>('UAH')

  const calc = useMemo(() => {
    const mat = parseFloat(materials) || 0
    const hours = parseFloat(laborHours) || 0
    const rate = parseFloat(hourlyRate) || 0
    const ov = parseFloat(overhead) || 0
    const margin = Math.min(99, Math.max(0, parseFloat(profitMargin) || 0)) / 100
    const comm = Math.min(99, Math.max(0, parseFloat(galleryCommission) || 0)) / 100

    const labor = hours * rate
    const productionCosts = mat + labor + ov

    const artistShareRaw = margin >= 1 ? 0 : productionCosts / (1 - margin)
    const artistShare = Math.round(artistShareRaw * 100) / 100

    const retailRaw = comm >= 1 ? 0 : artistShare / (1 - comm)
    const suggestedRetail = Math.round(retailRaw * 100) / 100

    const businessProfit = Math.round((artistShare - productionCosts) * 100) / 100

    return {
      labor,
      productionCosts,
      artistShare,
      suggestedRetail,
      businessProfit,
      marginPercent: Math.round(margin * 100),
      commissionPercent: Math.round(comm * 100),
    }
  }, [materials, laborHours, hourlyRate, overhead, profitMargin, galleryCommission])

  const currencySymbol = currency === 'UAH' ? '₴' : currency === 'USD' ? '$' : '€'

  const format = (n: number) =>
    n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currencySymbol

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', padding: '24px 16px', fontFamily: 'sans-serif' }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>Калькулятор вартості картин</h1>
          <button
            onClick={() => router.push('/dashboard')}
            style={{ backgroundColor: '#334155', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
          >
            ← Назад
          </button>
        </div>

        <p style={{ color: '#94a3b8', fontSize: 14, marginBottom: 24 }}>
          Розрахунок на основі методу Artsy Shark: виробничі витрати → частка художника (з бажаним прибутком) → рекомендована роздрібна ціна для галереї.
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
        <div style={{ marginBottom: 16 }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Назва твору (необов’язково)</label>
          <input
            value={artworkName}
            onChange={(e) => setArtworkName(e.target.value)}
            placeholder="Наприклад: Весняний пейзаж"
            style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff', fontSize: 14 }}
          />
        </div>

        {/* 1. Production costs */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>1. Виробничі витрати</h2>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Матеріали та оформлення (фарби, полотно, рама тощо)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={materials}
              onChange={(e) => setMaterials(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Години роботи</label>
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
              <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Ставка за годину</label>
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

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Накладні витрати на цей твір (оренда, комунальні, інструменти тощо)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={overhead}
              onChange={(e) => setOverhead(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
            <p style={{ fontSize: 12, color: '#94a3b8', margin: '4px 0 0 0' }}>
              Приклад: місячні накладні 9000 ₴ / 10 робіт = 900 ₴ на твір.
            </p>
          </div>

          <div style={{ padding: 12, backgroundColor: '#0f172a', borderRadius: 8, fontWeight: 700 }}>
            Загальні виробничі витрати: {format(calc.productionCosts)}
            <div style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginTop: 4 }}>
              (матеріали + праця {format(calc.labor)} + накладні)
            </div>
          </div>
        </div>

        {/* 2. Artist share */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>2. Частка художника (з прибутком)</h2>
          <p style={{ fontSize: 13, color: '#cbd5e1', margin: '0 0 12px 0' }}>
            Бажана маржа прибутку (наприклад, 15%). Частка = витрати / (1 − маржа). Це покриває витрати + прибуток.
          </p>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Бажана маржа прибутку (%)</label>
            <input
              type="number"
              min="0"
              max="99"
              step="1"
              value={profitMargin}
              onChange={(e) => setProfitMargin(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
          </div>

          <div style={{ padding: 12, backgroundColor: '#0f172a', borderRadius: 8, fontWeight: 700 }}>
            Частка художника: {format(calc.artistShare)}
            <div style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginTop: 4 }}>
              (витрати {format(calc.productionCosts)} ÷ {((1 - (parseFloat(profitMargin) || 0) / 100).toFixed(2))})
            </div>
          </div>
        </div>

        {/* 3. Gallery retail */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>3. Рекомендована роздрібна ціна (галерея)</h2>
          <p style={{ fontSize: 13, color: '#cbd5e1', margin: '0 0 12px 0' }}>
            При комісії галереї {calc.commissionPercent}% художник отримує {100 - calc.commissionPercent}% від роздрібної ціни.
          </p>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>Комісія галереї (%)</label>
            <input
              type="number"
              min="0"
              max="99"
              step="1"
              value={galleryCommission}
              onChange={(e) => setGalleryCommission(e.target.value)}
              style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #334155', backgroundColor: '#0f172a', color: '#fff' }}
            />
          </div>

          <div style={{ padding: 12, backgroundColor: '#052e16', borderRadius: 8, fontWeight: 700, color: '#86efac' }}>
            Рекомендована роздрібна ціна: {format(calc.suggestedRetail)}
          </div>
        </div>

        {/* 4. Profit */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, marginBottom: 24, border: '1px solid #334155' }}>
          <h2 style={{ fontSize: 16, margin: '0 0 12px 0', color: '#38bdf8' }}>4. Бізнес-прибуток</h2>
          <div style={{ padding: 12, backgroundColor: '#0f172a', borderRadius: 8, fontWeight: 700 }}>
            Прибуток: {format(calc.businessProfit)}
            <div style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginTop: 4 }}>
              (частка художника − виробничі витрати)
            </div>
          </div>
        </div>

        {/* Notes */}
        <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 16, fontSize: 13, color: '#cbd5e1', lineHeight: 1.5 }}>
          <h3 style={{ margin: '0 0 8px 0', color: '#38bdf8' }}>Корисні нотатки</h3>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>Це стартова точка. Перевірте ринкові очікування та реальну угоду з галереєю.</li>
            <li>При прямому продажі ви отримуєте повну роздрібну ціну, але самі покриваєте витрати на продаж (ярмарки, доставка, реклама, час).</li>
            <li>Праця оплачує створення твору. Прибуток — додатковий дохід після витрат.</li>
            <li>Перераховуйте періодично, коли змінюються матеріали, оренда або умови продажу.</li>
          </ul>
          <p style={{ marginTop: 12, fontSize: 12, color: '#94a3b8' }}>
            Метод адаптовано з Artsy Shark Art Pricing Calculation Sheet.
          </p>
        </div>
      </div>
    </div>
  )
}
