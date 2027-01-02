'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@supabase/supabase-js'
import TelegramConnect from '../../components/TelegramConnect'
import NotificationsModal from '../../components/NotificationsModal'
import FollowUpAlerts from '../../components/FollowUpAlerts'
import ApplicationsTrackerModal from '../../components/ApplicationsTrackerModal'
import { calculateMatch, ArtistProfile, Opportunity as MatchOpportunity } from '../../lib/matchEngine'
import { isRealBuyerRequest } from '../../lib/commercialDemandGate'
import { isUsableOpportunityUrl } from '../../lib/buildDigestPortion'
import { accessReason, trialEndsAt } from '../../lib/access'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
)

interface Opportunity {
  id: string
  title: string
  description?: string | null
  raw_description?: string | null
  created_at: string
  deadline?: string | null
  source_url?: string | null
  link?: string | null
  link_url?: string | null
  url?: string | null
  country?: string | null
  type?: string | null
  is_free?: boolean | null
  cost_amount?: number | string | null
  fee_amount?: number | string | null
  org_fee?: number | string | null
  techniques?: any
  genres?: any
  themes?: any
  eligible_countries?: any
  required_level?: string | null
}

type MatchedArtwork = {
  title: string
  score: number
  reasons: string[]
}

function emptyArtistProfile(): ArtistProfile {
  return {
    name: '',
    country: 'Україна',
    city: '',
    artistic_styles: [],
    techniques: [],
    materials: [],
    themes: [],
    series: [],
    professional_level: '',
    target_countries: [],
    preferred_opportunity_types: ['exhibition', 'open_call', 'competition', 'residency', 'grant'],
  }
}

function toArray(raw: any): string[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map((i) => String(i).trim()).filter(Boolean)
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.map((i) => String(i).trim()).filter(Boolean)
    } catch {
      return raw.split(',').map((s) => s.trim()).filter(Boolean)
    }
  }
  return []
}

function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
}

function uniqueStrings(items: string[]): string[] {
  return Array.from(new Set(items.map((s) => String(s).trim()).filter(Boolean)))
}

function tokenizeQueryText(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[«»""()[\].,;:!?/\\|+*_—–-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4)
}

function scoreArtworkAgainstRequest(art: any, queryText: string): MatchedArtwork {
  const title = String(art?.title || '').trim()
  const themes = toArray(art?.themes)
  const styles = toArray(art?.styles)
  const techniques = toArray(art?.techniques_list || art?.techniques)
  const workTypes = toArray(art?.work_types)
  const spaces = toArray(art?.suitable_spaces)
  const materials = toArray(art?.materials)
  const query = String(queryText || '').toLowerCase()
  const tokens = tokenizeQueryText(query)
  const reasons: string[] = []
  let score = 0

  const registerHit = (label: string, values: string[], weight: number) => {
    values.forEach((value) => {
      const v = String(value || '').trim()
      if (!v) return
      const low = v.toLowerCase()
      const parts = low.split(/\s+/).filter((p) => p.length >= 4)
      const tokenHit = tokens.some((t) => low.includes(t) || t.includes(low))
      const phraseHit = query.includes(low) || parts.some((p) => query.includes(p))
      if (tokenHit || phraseHit) {
        score += weight
        if (reasons.length < 3) reasons.push(`${label}: ${v}`)
      }
    })
  }

  registerHit('тема', themes, 3)
  registerHit('простір', spaces, 3)
  registerHit('техніка', techniques, 2)
  registerHit('стиль', styles, 2)
  registerHit('тип', workTypes, 2)
  registerHit('матеріал', materials, 1)

  if (title) {
    const lowTitle = title.toLowerCase()
    if (tokens.some((t) => lowTitle.includes(t))) {
      score += 2
      if (reasons.length < 3) reasons.push(`назва: ${title}`)
    }
  }

  return {
    title: title || 'Без назви',
    score,
    reasons: uniqueStrings(reasons).slice(0, 3),
  }
}

function matchArtworksToRequest(artworks: any[], request: any): MatchedArtwork[] {
  const queryText = [
    request?.title || '',
    request?.description || '',
    request?.what_is_needed || '',
  ].join(' ')

  return (Array.isArray(artworks) ? artworks : [])
    .map((art) => scoreArtworkAgainstRequest(art, queryText))
    .filter((row) => row.score > 0 && row.title && row.title !== 'Без назви')
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

function formatMatchedWorksLine(matched: MatchedArtwork[]): string {
  if (!matched.length) return ''
  return matched
    .map((row) => {
      const why = row.reasons.length ? ` — ${row.reasons.join('; ')}` : ''
      return `«${row.title}»${why}`
    })
    .join('; ')
}

function isFreshMatchingRequest(reqItem: any, now = Date.now()): boolean {
  const added = Date.parse(String(reqItem?.created_at || reqItem?.date_added || ''))
  if (Number.isFinite(added) && now - added > 45 * 24 * 60 * 60 * 1000) return false

  const url = String(reqItem?.source_url || '').toLowerCase()
  if (!url) return false
  if (url.indexOf('instagram.com/') !== -1) return false
  if (url.indexOf('e-lot.com.ua') !== -1) return false

  return isRealBuyerRequest({
    title: reqItem?.title,
    description: reqItem?.description,
    what_is_needed: reqItem?.what_is_needed,
    organization: reqItem?.organization,
    source_url: reqItem?.source_url,
    deadline: reqItem?.deadline,
  })
}

const PIPELINE_STATUSES = ['FOUND', 'INTERESTED', 'PREPARING', 'SUBMITTED', 'WAITING', 'SELECTED', 'REJECTED']

function isPipelineApplicationStatus(status: unknown): boolean {
  const key = String(status || '').trim().toUpperCase()
  return PIPELINE_STATUSES.indexOf(key) !== -1
}

export default function DashboardPage() {
  const [userName, setUserName] = useState('')
  const [userObj, setUserObj] = useState<{ id: string; telegram_chat_id?: string | null } | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isCommercialModalOpen, setIsCommercialModalOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [dailyCount, setDailyCount] = useState<number>(0)
  const [monthlyMatchedCount, setMonthlyMatchedCount] = useState<number>(0)
  const [upcomingDeadlinesCount, setUpcomingDeadlinesCount] = useState<number>(0)
  const [modalOpportunities, setModalOpportunities] = useState<any[]>([])
  const [commercialOpportunities, setCommercialOpportunities] = useState<any[]>([])
  const [savedItemsForAlerts, setSavedItemsForAlerts] = useState<any[]>([])
  const [isApplicationsModalOpen, setIsApplicationsModalOpen] = useState(false)
  const [applicationItems, setApplicationItems] = useState<any[]>([])
  const [isDeadlineModalOpen, setIsDeadlineModalOpen] = useState(false)
  const [recentRelevantOpps, setRecentRelevantOpps] = useState<any[]>([])
  const [hasNoRecentRelevant, setHasNoRecentRelevant] = useState(false)
  const [generatingProposalId, setGeneratingProposalId] = useState<string | null>(null)
  const [generatingMatchingWorksId, setGeneratingMatchingWorksId] = useState<string | null>(null)
  const [proposalModalData, setProposalModalData] = useState<{ title: string; text: string; contactPerson?: string; organization?: string } | null>(null)
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null)
  const [userArtworks, setUserArtworks] = useState<any[]>([])
  const [billingProfile, setBillingProfile] = useState<any>(null)
  const [authCreatedAt, setAuthCreatedAt] = useState<string | null>(null)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  
  // Artist Statement modal states
  const [showStatementModal, setShowStatementModal] = useState(false)
  const [statementLang, setStatementLang] = useState<'uk' | 'en'>('uk')
  const [statementTone, setStatementTone] = useState<'neutral' | 'professional' | 'emotional' | 'short'>('neutral')
  const [statementAdditional, setStatementAdditional] = useState('')
  const [generatedStatement, setGeneratedStatement] = useState('')
  const [statementLoading, setStatementLoading] = useState(false)

  useEffect(() => {
    let isMounted = true

    const loadDashboardData = async () => {
      setLoading(true)
      const { data: { user } } = await supabase.auth.getUser()
      setAuthCreatedAt(user?.created_at || null)
      if (!user || !isMounted) {
        setLoading(false)
        return
      }

      let artistProfileData: ArtistProfile = emptyArtistProfile()

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle()

      if (!isMounted) return

      if (profile?.full_name) setUserName(profile.full_name)
      setBillingProfile(profile || null)
      setUserObj({
        id: user.id,
        telegram_chat_id: profile?.telegram_chat_id || null,
      })

      if (profile) {
        artistProfileData = {
          ...emptyArtistProfile(),
          name: profile.full_name || '',
          country: 'Україна',
          techniques: toArray(profile.profile_techniques || profile.techniques),
          professional_level: profile.artist_level || '',
          target_countries: toArray(profile.search_countries),
        }
      }

      const { data: artProfile } = await supabase
        .from('artist_profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle()

      if (artProfile) {
        artistProfileData = {
          name: artProfile.name || artistProfileData.name,
          country: artProfile.country || artistProfileData.country,
          city: artProfile.city || artistProfileData.city,
          artistic_styles: toArray(artProfile.artistic_styles).length ? toArray(artProfile.artistic_styles) : artistProfileData.artistic_styles,
          techniques: toArray(artProfile.techniques).length ? toArray(artProfile.techniques) : artistProfileData.techniques,
          materials: toArray(artProfile.materials).length ? toArray(artProfile.materials) : artistProfileData.materials,
          themes: toArray(artProfile.themes).length ? toArray(artProfile.themes) : artistProfileData.themes,
          series: toArray(artProfile.series).length ? toArray(artProfile.series) : artistProfileData.series,
          professional_level: artProfile.professional_level || artistProfileData.professional_level,
          target_countries: toArray(artProfile.target_countries).length ? toArray(artProfile.target_countries) : artistProfileData.target_countries,
          preferred_opportunity_types: toArray(artProfile.preferred_opportunity_types).length
            ? toArray(artProfile.preferred_opportunity_types)
            : artistProfileData.preferred_opportunity_types,
        }
      }

      const { data: works } = await supabase
        .from('artist_artworks')
        .select('*')
        .eq('user_id', user.id)

      if (works && isMounted) {
        setUserArtworks(works)
        const workStyles = works.flatMap((w: any) => toArray(w.styles))
        const workTechs = works.flatMap((w: any) => toArray(w.techniques_list || w.techniques))
        const workMaterials = works.flatMap((w: any) => toArray(w.materials))
        const workThemes = works.flatMap((w: any) => toArray(w.themes))
        const workTitles = works.map((w: any) => w.title).filter(Boolean)
        artistProfileData = {
          ...artistProfileData,
          artistic_styles: artistProfileData.artistic_styles.length ? artistProfileData.artistic_styles : workStyles,
          techniques: artistProfileData.techniques.length ? artistProfileData.techniques : workTechs,
          materials: artistProfileData.materials.length ? artistProfileData.materials : workMaterials,
          themes: artistProfileData.themes.length ? artistProfileData.themes : workThemes,
          series: artistProfileData.series.length ? artistProfileData.series : workTitles.slice(0, 5),
        }
      }

      const { data: savedOpps } = await supabase
        .from('saved_opportunities')
        .select('*, opportunity:opportunities(*)')
        .eq('user_id', user.id)

      if (savedOpps && isMounted) {
        const submittedOnly = savedOpps.filter((item: any) =>
          item.status === 'submitted' || item.status === 'applied' || item.is_submitted === true || item.applied === true
        )
        setSavedItemsForAlerts(submittedOnly)
        setApplicationItems(savedOpps.filter((item: any) => isPipelineApplicationStatus(item.status)))
      }

      const { data: commOpps } = await supabase
        .from('commercial_opportunities')
        .select('*')
        .order('date_added', { ascending: false })

      if (commOpps && isMounted) {
        const withSource = commOpps.filter((comm: any) => isValidHttpUrl(comm.source_url))
        const formattedComm = withSource.map((comm: any) => {
          const mappedCommOpp: MatchOpportunity = {
            id: comm.id,
            title: comm.title,
            type: 'commercial',
            eligible_countries: [comm.country || 'Україна'],
            deadline: comm.deadline || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            fee: 0,
            currency: comm.currency || 'UAH',
            techniques: [],
            themes: [],
          }
          const match = calculateMatch(artistProfileData, mappedCommOpp)
          return {
            id: comm.id,
            title: comm.title,
            description: comm.description || '',
            what_is_needed: comm.what_is_needed || '',
            budget: comm.budget,
            currency: comm.currency || 'UAH',
            organization: comm.organization || 'Партнерський проєкт',
            contact_person: comm.contact_person || 'Менеджер проєкту',
            contact_method: comm.contact_method || 'artfinenation@gmail.com',
            source_url: String(comm.source_url).trim(),
            created_at: comm.date_added || new Date().toISOString(),
            deadline: comm.deadline || undefined,
            matchScore: match.score > 0 ? match.score : 85,
            matchReasons: match.reasons,
          }
        })
        setCommercialOpportunities(formattedComm.filter((item) => isFreshMatchingRequest(item)))
      }

      try {
        const res = await fetch(`/api/user-stats?user_id=${user.id}`)
        const json = await res.json()
        if (json.success && isMounted) {
          setDailyCount(json.daily_count || 0)
          setMonthlyMatchedCount(json.monthly_matched_count || 0)
          setUpcomingDeadlinesCount(json.upcoming_deadlines_count || 0)
        }
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData?.session?.access_token
        if (accessToken) {
          await fetch('/api/refresh-digest', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + accessToken },
          })
        }

        const { data: digestProfile } = await supabase
          .from('profiles')
          .select('digest_opportunity_ids')
          .eq('id', user.id)
          .maybeSingle()

        const rawDigestIds = digestProfile?.digest_opportunity_ids
        let digestIds: string[] = []
        if (Array.isArray(rawDigestIds)) {
          digestIds = rawDigestIds.map((id: any) => String(id)).filter(Boolean)
        } else if (typeof rawDigestIds === 'string' && rawDigestIds.trim()) {
          try {
            const parsed = JSON.parse(rawDigestIds)
            if (Array.isArray(parsed)) digestIds = parsed.map((id: any) => String(id)).filter(Boolean)
          } catch {
            digestIds = []
          }
        }

        const startOfToday = new Date()
        startOfToday.setHours(0, 0, 0, 0)

        if (digestIds.length === 0) {
          setModalOpportunities([])
          setRecentRelevantOpps([])
          setHasNoRecentRelevant(true)
        } else {
          const { data: opps } = await supabase
            .from('opportunities')
            .select('*')
            .in('id', digestIds)
            .eq('is_active', true)

          const sourceOpps = Array.isArray(opps) ? opps : []

          const formattedOpps = sourceOpps.map((opp: Opportunity) => {
            const mappedOpp: MatchOpportunity = {
              id: opp.id,
              title: opp.title,
              type: opp.type || 'open_call',
              eligible_countries: opp.eligible_countries || ['Україна', 'Worldwide'],
              deadline: opp.deadline || new Date().toISOString(),
              fee: Number(opp.fee_amount || opp.cost_amount || opp.org_fee || 0),
              currency: 'USD',
              techniques: Array.isArray(opp.techniques) ? opp.techniques : [],
              themes: Array.isArray(opp.themes) ? opp.themes : [],
              required_level: opp.required_level || undefined,
            }
            const match = calculateMatch(artistProfileData, mappedOpp)
            return {
              id: opp.id,
              title: opp.title,
              description: opp.raw_description || opp.description || '',
              created_at: opp.created_at || new Date().toISOString(),
              deadline: opp.deadline || undefined,
              link_url: opp.source_url || opp.link || opp.link_url || opp.url || undefined,
              country: opp.country || '',
              eligible_countries: opp.eligible_countries || [],
              matchScore: match.score,
              matchReasons: match.reasons,
              recommendedAction: match.recommendedAction,
            }
          })

          const order = new Map(digestIds.map((id, index) => [id, index]))
          formattedOpps.sort((a, b) => {
            const ai = order.has(a.id) ? (order.get(a.id) as number) : 999
            const bi = order.has(b.id) ? (order.get(b.id) as number) : 999
            if (ai !== bi) return ai - bi
            return (b.matchScore || 0) - (a.matchScore || 0)
          })

          const listingTitleRe = /актуальний open call та події|актуальні гранти та конкурсні програми|worldwide network open calls|grants database|eu supports ukraine through culture|swiss arts council residencies|selected artists in residence|selected projects/i
          const geoBlob = String(profile?.search_countries || profile?.target_countries || '').toLowerCase()
          const ukraineOnly =
            /україн|ukraine/.test(geoBlob) &&
            !/international|worldwide|європ|europe|\beu\b/.test(geoBlob)

          const visibleOpps = formattedOpps.filter((item) => {
            if (listingTitleRe.test(String(item.title || ''))) return false
            if (!isUsableOpportunityUrl({
              source_url: item.link_url,
              title: item.title,
            })) return false
            return true
          })
          const threeDaysAgo = Date.now() - 3 * 24 * 60 * 60 * 1000
          const last3Days = visibleOpps.filter((item) => {
            const t = new Date(item.created_at || 0).getTime()
            return t >= threeDaysAgo
          })
          const todayOnly = visibleOpps.filter((item) => {
            const t = new Date(item.created_at || 0).getTime()
            return t >= startOfToday.getTime()
          })
const hasAfn = visibleOpps.some((item) =>
            /art fine nation|artfinenation/i.test(String(item.title || '') + String(item.link_url || ''))
          )
          if (!hasAfn) {
            const { data: afnRows } = await supabase
              .from('opportunities')
              .select('*')
              .eq('is_active', true)
              .or('title.ilike.%Art Fine Nation%,source_url.ilike.%artfinenation%')
              .limit(1)
            const afn = Array.isArray(afnRows) && afnRows.length > 0 ? afnRows[0] : null
            if (afn) {
              const mapped: any = {
                id: afn.id,
                title: afn.title,
                description: afn.raw_description || afn.description || '',
                created_at: afn.created_at || new Date().toISOString(),
                deadline: afn.deadline || undefined,
                link_url: afn.source_url || afn.link || afn.link_url || afn.url || undefined,
                country: afn.country || '',
                eligible_countries: afn.eligible_countries || [],
                matchScore: 99,
                matchReasons: ['Завжди доступний open call Art Fine Nation'],
                recommendedAction: 'Переглянути',
              }
              visibleOpps.unshift(mapped)
            }
          }
          const finalList = last3Days.length > 0 ? last3Days : visibleOpps
          const hasAfnInFinal = finalList.some((item) =>
            /art fine nation|artfinenation/i.test(String(item.title || '') + String(item.link_url || ''))
          )
          if (!hasAfnInFinal) {
            const afnItem = visibleOpps.find((item) =>
              /art fine nation|artfinenation/i.test(String(item.title || '') + String(item.link_url || ''))
            )
            if (afnItem) finalList.unshift(afnItem)
          }
          setModalOpportunities(finalList)
          setRecentRelevantOpps(todayOnly)
          setHasNoRecentRelevant(todayOnly.length === 0)
        }
      } catch (err) {
        console.error('Помилка завантаження статистики:', err)
      }

      if (isMounted) setLoading(false)
    }

    loadDashboardData()
    return () => { isMounted = false }
  }, [])

  const reason = accessReason({
    billing_exempt: billingProfile?.billing_exempt,
    subscription_status: billingProfile?.subscription_status,
    subscription_end: billingProfile?.subscription_end,
    created_at: authCreatedAt,
  })
  const subscribeUrl = process.env.NEXT_PUBLIC_SUBSCRIBE_URL || 'https://secure.wayforpay.com/sub/povodyr.com'

  const handleGenerateProposal = async (comm: any) => {
    if (!userObj?.id) return
    setGeneratingProposalId(comm.id)
    try {
      const matched = matchArtworksToRequest(userArtworks, comm)
      const matchedLine = formatMatchedWorksLine(matched)
      const res = await fetch('/api/generate-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opportunityId: comm.id,
          opportunityTitle: comm.title,
          opportunityDescription: [comm.description, comm.what_is_needed].filter(Boolean).join('\n\n'),
          matchReasons: comm.matchReasons || [],
          userId: userObj.id,
          isCommercial: true,
          matchedWorksLine: matchedLine,
        }),
      })
      const data = await res.json()
      if (data.text) {
        setProposalModalData({
          title: comm.title,
          text: data.text,
          contactPerson: comm.contact_person,
          organization: comm.organization,
        })
      } else {
        alert(data.error || 'Не вдалося згенерувати пропозицію')
      }
    } catch (e) {
      alert('Помилка мережі')
    } finally {
      setGeneratingProposalId(null)
    }
  }

  const handleSendFeedback = async (feedback: string) => {
    if (!userObj?.id || !proposalModalData) return
    try {
      await fetch('/api/send-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: userObj.id,
          feedback,
          title: proposalModalData.title,
          text: proposalModalData.text,
        }),
      })
      alert('Дякуємо за відгук!')
    } catch {
      alert('Не вдалося надіслати відгук')
    }
  }

  const getDeadlineDetails = (deadline?: string) => {
    if (!deadline) return { indicator: '⚪', label: 'не вказано' }
    const d = new Date(deadline)
    if (Number.isNaN(d.getTime())) return { indicator: '⚪', label: 'не вказано' }
    const diff = d.getTime() - Date.now()
    const days = Math.ceil(diff / 86400000)
    if (days < 0) return { indicator: '🔴', label: 'прострочено' }
    if (days <= 3) return { indicator: '🟠', label: `${days} дн.` }
    if (days <= 7) return { indicator: '🟡', label: `${days} дн.` }
    return { indicator: '🟢', label: `${days} дн.` }
  }

  return (
    <div style={{ minHeight: '100dvh', backgroundColor: '#0f172a', color: '#f8fafc', padding: '16px 12px 40px' }}>
      <div style={{ maxWidth: 480, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0' }}>Вітаю, {userName || 'митцю'}!</h1>
          <div style={{ fontSize: 13, color: '#94a3b8' }}>
            {dailyCount} нових можливостей сьогодні · {monthlyMatchedCount} за місяць
          </div>
        </div>
        <div style={{ marginBottom: 16, backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: 16, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 18 }}>👤</span>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#94a3b8', letterSpacing: 0.5 }}>ЗАПАМ'ЯТАВ ПРО ВАС</span>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>Ваш профіль · стиль · техніка · теми · цілі</div>
          <button
            onClick={() => window.location.href = '/profile'}
            style={{
              width: '100%',
              backgroundColor: '#0f172a',
              color: '#fff',
              border: '1px solid #334155',
              borderRadius: 12,
              padding: '14px',
              fontSize: 15,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ✏️ ОНОВИТИ ІНФОРМАЦІЮ ПРО СЕБЕ
          </button>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 10, textAlign: 'center' }}>
            Чим більше POVODYR знає про вас, тим точніше він шукає саме для Вас можливості.
          </div>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          style={{
            width: '100%',
            backgroundColor: '#2563eb',
            color: '#fff',
            border: 'none',
            borderRadius: 14,
            padding: '16px',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
            marginBottom: 12,
          }}
        >
          🧭 ЗНАЙШОВ ДЛЯ ВАС КУДИ ПОДАТИ ({modalOpportunities.length})
        </button>

        <button
          onClick={() => setIsCommercialModalOpen(true)}
          style={{
            width: '100%',
            backgroundColor: '#059669',
            color: '#fff',
            border: 'none',
            borderRadius: 14,
            padding: '16px',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
            marginBottom: 12,
          }}
        >
          💰 ЗНАЙШОВ КОМУ ПРОДАТИ<br />
          <span style={{ fontSize: 12, fontWeight: 500 }}>(допрацьовуємо цей блок)</span>
        </button>

        <button
          onClick={() => {
            if (reason === 'locked') {
              alert('Генерація Artist Statement доступна з активною підпискою або під час пробного періоду.')
              window.open(subscribeUrl, '_blank')
              return
            }
            setShowStatementModal(true)
            setGeneratedStatement('')
          }}
          style={{
            width: '100%',
            backgroundColor: '#8b5cf6',
            color: '#fff',
            border: 'none',
            borderRadius: 14,
            padding: '16px',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
            marginBottom: 16,
          }}
        >
          ✨ Згенерувати Artist Statement
        </button>
<button
  onClick={() => {
    const reason = accessReason({
      billing_exempt: billingProfile?.billing_exempt,
      subscription_status: billingProfile?.subscription_status,
      subscription_end: billingProfile?.subscription_end,
      created_at: authCreatedAt,
    })
    if (reason === 'locked') {
      alert('Калькулятор вартості картин доступний з активною підпискою або під час пробного періоду.')
      window.open(process.env.NEXT_PUBLIC_SUBSCRIBE_URL || 'https://secure.wayforpay.com/sub/povodyr.com', '_blank')
      return
    }
    window.location.href = '/pricing-calculator'
  }}
  style={{
    width: '100%',
    backgroundColor: '#7c3aed',
    color: '#fff',
    border: 'none',
    borderRadius: 14,
    padding: '16px',
    fontSize: 16,
    fontWeight: 700,
    cursor: 'pointer',
    marginBottom: 12,
  }}
>
 🧮 Калькулятор вартості картин
</button>
        <div style={{ marginBottom: 16, backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: 16, overflow: 'hidden' }}>
          <button
            onClick={() => setIsGuideOpen(!isGuideOpen)}
            style={{
              width: '100%',
              backgroundColor: '#1e293b',
              border: 'none',
              padding: '14px 16px',
              color: '#f8fafc',
              fontSize: '15px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>📖 Як користуватися POVODYR</span>
            <span style={{ fontSize: '14px', color: '#38bdf8' }}>{isGuideOpen ? '▲' : '▼'}</span>
          </button>
          {isGuideOpen && (
            <div style={{ padding: '0 16px 16px 16px', fontSize: 14, color: '#e2e8f0', lineHeight: 1.55 }}>
                    <p><strong>👉️1️⃣ Заповніть профіль</strong><br />Натисніть «Оновити інформацію про себе». Додайте ім’я, біографію, рівень, техніки, країни пошуку.<br />Чим точніше профіль — тим кращі ваші персональні підбірки.</p>
      <p><strong>Як додати роботи (картини)</strong><br />У профілі в розділі «Розширене портфоліо робіт» натисніть «+ Додати новий твір».<br />Фото не завантажується в кабінет — потрібно вставити посилання на фото картини.<br />Посилання може бути з вашого сайту, Instagram або Facebook.<br />Важливо: посилання має вести саме на фото конкретної картини, а не на профіль загалом.<br />Приклад галерейної сторінки: <a href="https://www.instagram.com/artvanda4u/" target="_blank" rel="noopener noreferrer" style={{ color: '#60a5fa' }}>instagram.com/artvanda4u</a> — там лише дописи з картинами.</p>
              <p><strong>👉️2️⃣ Згенеруйте еталонний Artist Statement</strong><br />У профілі є кнопка «Згенерувати Artist Statement». Вона створює професійний текст про вашу практику українською або англійською. Його можна використати в заявках і на сайтах.</p>
              <p><strong>👉️3️⃣ Дивіться можливості</strong><br />На головному екрані кнопка «Знайшов для вас куди подати» відкриває список конкурсів, виставок, грантів і резиденцій під ваш профіль.</p>
              <p><strong>👉️4️⃣ Працюйте з можливістю</strong><br />У картці можна згенерувати пакет документів, перейти на першоджерело, зберегти в закладки або додати до своїх заявок.</p>
              <p><strong>👉️5️⃣ Комерційні запити</strong><br />Кнопка «Знайшов кому продати» показує запити покупців, галерей які беруть картини на комісію, готелів і дизайнерів. Підготовка пропозиції доступна з підпискою.</p>
              <p><strong>👉️6️⃣ Сповіщення</strong><br />Підключіть Телеграм, щоб отримувати сповіщення про нові добірки і нічого не пропустити.</p>
              <p><strong>👉️7️⃣ Відстежуйте заявки</strong><br />У блоці «Відстежую ваші заявки» можна бачити статуси та дедлайни по тих можливостях, що Ви відмітили, як цікаві, чи відправили свої пропозиції.</p>
              <a
                href="mailto:artfinenation@gmail.com"
                style={{
                  display: 'inline-block',
                  marginTop: 8,
                  backgroundColor: '#2563eb',
                  color: '#fff',
                  textDecoration: 'none',
                  borderRadius: 8,
                  padding: '10px 16px',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                НАПИСАТИ У ПІДТРИМКУ
              </a>
            </div>
          )}
        </div>

        <div style={{ textAlign: 'center', marginTop: 32, borderTop: '1px solid #1e293b', paddingTop: 24 }}>
          <h3 style={{ margin: '0 0 8px 0', fontSize: 18, fontWeight: 700, letterSpacing: '1px' }}>POVODYR</h3>
          <p style={{ margin: '0 0 16px 0', fontSize: 13, color: '#94a3b8' }}>
            Ви створюєте картини. POVODYR допомагає їм знайти шлях.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
            <img
              src="/icon-192.jpg"
              alt="POVODYR logo"
              style={{ width: 60, height: 'auto', borderRadius: 12, border: '1px solid #334155' }}
              onError={(e) => { (e.target as HTMLElement).style.display = 'none' }}
            />
          </div>
        </div>

        <NotificationsModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          notifications={modalOpportunities}
          title="ЗНАЙШОВ ДЛЯ ВАС КУДИ ПОДАТИ"
        />

        <ApplicationsTrackerModal
          isOpen={isApplicationsModalOpen}
          onClose={() => setIsApplicationsModalOpen(false)}
          items={applicationItems}
          onStatusChange={(savedId, newStatus) => {
            setApplicationItems((prev) => prev.map((item: any) => (
              item.id === savedId ? { ...item, status: newStatus } : item
            )))
          }}
        />

        {isDeadlineModalOpen && (
          <div
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              zIndex: 9999, padding: 16,
            }}
            onClick={() => setIsDeadlineModalOpen(false)}
          >
            <div
              style={{
                backgroundColor: '#1a1d2d',
                border: '1px solid #334155',
                borderRadius: 16,
                width: '100%',
                maxWidth: 560,
                maxHeight: '85vh',
                overflowY: 'auto',
                color: '#fff',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #334155' }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>ДЕДЛАЙНИ</h2>
                <button
                  onClick={() => setIsDeadlineModalOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: 24, cursor: 'pointer' }}
                >
                  ×
                </button>
              </div>
              <div style={{ padding: 16 }}>
                {applicationItems.filter((item: any) => item.opportunity?.deadline).length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', padding: '32px 8px', fontSize: 14 }}>
                    Немає заявок із дедлайном.
                  </div>
                ) : (
                  applicationItems
                    .filter((item: any) => item.opportunity?.deadline)
                    .map((item: any) => {
                      const info = getDeadlineDetails(item.opportunity?.deadline)
                      const d = new Date(item.opportunity.deadline)
                      const dateLabel = Number.isNaN(d.getTime()) ? 'не вказано' : d.toLocaleDateString('uk-UA')
                      return (
                        <div
                          key={item.id}
                          style={{
                            backgroundColor: '#0f172a',
                            border: '1px solid #334155',
                            borderRadius: 12,
                            padding: 12,
                            marginBottom: 10,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 16 }}>{info.indicator}</span>
                            <span style={{ fontSize: 12, color: '#cbd5e1' }}>{info.label}</span>
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
                            {item.opportunity?.title || 'Можливість без назви'}
                          </div>
                          <div style={{ fontSize: 12, color: '#94a3b8' }}>
                            Дата: {dateLabel}
                          </div>
                        </div>
                      )
                    })
                )}
              </div>
            </div>
          </div>
        )}

        {isCommercialModalOpen && (
          <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 1000, padding: 16,
          }}>
            <div style={{
              backgroundColor: '#1e293b', border: '1px solid #334155',
              borderRadius: 16, padding: 20, width: '100%', maxWidth: 440,
              maxHeight: '85dvh', overflowY: 'auto', color: '#fff',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ margin: 0, fontSize: 18, color: '#34d399' }}>🤝 ЗНАЙШОВ КОМУ ЗАПРОПОНУВАТИ, ЩОБ ПРОДАТИ</h3>
                <button
                  onClick={() => setIsCommercialModalOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: 18, cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>
              <p style={{ fontSize: '13px', color: '#94a3b8', marginBottom: 16 }}>
                Галереї, консультанти та замовники, які працюють з художниками. Ви можете запропонувати їм свої роботи на продаж або комісію.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {commercialOpportunities.length === 0 ? (
                  <p style={{ textAlign: 'center', color: '#94a3b8', padding: '20px 0' }}>Наразі немає активних комерційних запитів.</p>
                ) : (
                  commercialOpportunities.map((comm: any) => (
                    <div key={comm.id} style={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, padding: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '11px', color: '#38bdf8' }}>
                        <span>Відповідає на {comm.matchScore}%</span>
                        <span>Бюджет: {comm.budget} {comm.currency}</span>
                      </div>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '14px', fontWeight: 600, color: '#fff' }}>{comm.title}</h4>
                      <p style={{ margin: '0 0 6px 0', fontSize: '12px', color: '#94a3b8', lineHeight: 1.4 }}>{comm.description}</p>
                      {(/gallery|галер|loriginal|zatista|lartgallery|artdom|eastwestfineart/i.test(String(comm.source_url || '') + String(comm.organization || '') + String(comm.subtype || ''))) && (
                        <p style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#34d399', lineHeight: 1.3 }}>
                          Це галерея / консультант, які працюють з художниками. Ви можете запропонувати їм свої роботи на продаж або комісію.
                        </p>
                      )}
                      {comm.what_is_needed && (
                        <p style={{ margin: '0 0 6px 0', fontSize: '11px', color: '#34d399', lineHeight: 1.3 }}>
                          <strong>Вимоги:</strong> {comm.what_is_needed}
                        </p>
                      )}
                      <div style={{ backgroundColor: '#1e293b', borderRadius: 8, padding: '8px', marginBottom: '10px', fontSize: '11px', border: '1px solid #334155' }}>
                        <div style={{ color: '#f8fafc', fontWeight: 600, marginBottom: 2 }}>🏢 Замовник: {comm.organization}</div>
                        <div style={{ color: '#cbd5e1' }}>👤 Контактна особа: {comm.contact_person}</div>
                      </div>
                      <a
                        href={/eastwestfineart\.com/i.test(comm.source_url || '') ? 'https://eastwestfineart.com/contact/locations/' : comm.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-block',
                          backgroundColor: '#2563eb',
                          color: '#fff',
                          textDecoration: 'none',
                          borderRadius: 8,
                          padding: '8px 12px',
                          fontSize: '12px',
                          fontWeight: 600,
                          textAlign: 'center',
                          width: '100%',
                          boxSizing: 'border-box',
                          marginBottom: '8px',
                        }}
                      >
                        🔗 Відкрити запит замовника
                      </a>
                      <button
                        onClick={() => handleGenerateProposal(comm)}
                        disabled={generatingProposalId === comm.id}
                        style={{
                          width: '100%',
                          backgroundColor: '#10b981',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 8,
                          padding: '8px 12px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          textAlign: 'center',
                        }}
                      >
                        {generatingProposalId === comm.id ? '⏳ Генерація пропозиції...' : '✍️ Підготувати пропозицію та контакти'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {proposalModalData && (
          <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 1000, padding: 16,
          }}>
            <div style={{
              backgroundColor: '#1e293b', border: '1px solid #334155',
              borderRadius: 16, padding: 20, width: '100%', maxWidth: 440,
              maxHeight: '85dvh', overflowY: 'auto', color: '#fff',
            }}>
              <h3 style={{ margin: '0 0 8px 0', fontSize: 16, color: '#38bdf8' }}>
                {proposalModalData.title}
              </h3>
              {proposalModalData.organization && (
                <div style={{ backgroundColor: '#0f172a', padding: 8, borderRadius: 8, marginBottom: 10, fontSize: '12px', border: '1px solid #334155' }}>
                  <div style={{ color: '#34d399', fontWeight: 600 }}>Замовник: {proposalModalData.organization}</div>
                  <div style={{ color: '#cbd5e1' }}>Контактна особа: {proposalModalData.contactPerson}</div>
                </div>
              )}
              <textarea
                value={proposalModalData.text}
                onChange={(e) => setProposalModalData({ ...proposalModalData, text: e.target.value })}
                style={{
                  width: '100%', height: 160, backgroundColor: '#0f172a',
                  color: '#e2e8f0', border: '1px solid #334155', borderRadius: 8,
                  padding: 10, fontSize: '13px', resize: 'none', boxSizing: 'border-box',
                  marginBottom: 12, outline: 'none',
                }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(proposalModalData.text)
                    alert('Текст скопійовано до буферу обміну!')
                  }}
                  style={{
                    backgroundColor: '#334155', color: '#fff', border: '1px solid #475569',
                    borderRadius: 8, padding: '10px 8px', fontSize: '12px', fontWeight: 600,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  }}
                >
                  <span>📋</span> Копіювати текст
                </button>
                <button
                  onClick={() => {
                    const blob = new Blob([proposalModalData.text], { type: 'text/plain;charset=utf-8' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'proposal.txt'
                    a.click()
                    URL.revokeObjectURL(url)
                  }}
                  style={{
                    backgroundColor: '#334155', color: '#fff', border: '1px solid #475569',
                    borderRadius: 8, padding: '10px 8px', fontSize: '12px', fontWeight: 600,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  }}
                >
                  <span>💾</span> Завантажити (.txt)
                </button>
              </div>
              <div style={{
                backgroundColor: '#0f172a',
                border: '1px solid #334155',
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}>
                <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: 10, color: '#e2e8f0' }}>
                  Як вам цей варіант?
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <button
                    onClick={() => handleSendFeedback('Добре, можна використовувати')}
                    style={{
                      backgroundColor: '#059669', color: 'white', border: 'none',
                      borderRadius: 8, padding: '10px', fontSize: '13px', fontWeight: 600,
                      cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    ✅ Добре, можна використовувати
                  </button>
                  <button
                    onClick={() => handleSendFeedback('Потрібно змінити тон / зробити більш особистим')}
                    style={{
                      backgroundColor: '#1e293b', color: '#e2e8f0', border: '1px solid #475569',
                      borderRadius: 8, padding: '10px', fontSize: '13px', fontWeight: 600,
                      cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    ✏️ Потрібно змінити тон
                  </button>
                  <button
                    onClick={() => handleSendFeedback('Занадто офіційно / канцелярсько')}
                    style={{
                      backgroundColor: '#1e293b', color: '#e2e8f0', border: '1px solid #475569',
                      borderRadius: 8, padding: '10px', fontSize: '13px', fontWeight: 600,
                      cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    📄 Занадто офіційно
                  </button>
                  <button
                    onClick={() => handleSendFeedback('Не підходить взагалі')}
                    style={{
                      backgroundColor: '#1e293b', color: '#f87171', border: '1px solid #475569',
                      borderRadius: 8, padding: '10px', fontSize: '13px', fontWeight: 600,
                      cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    ❌ Не підходить
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                {reason === 'trial' || reason === 'locked' ? (
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#fbbf24', marginBottom: 8, letterSpacing: 0.3 }}>
                      ВІДПРАВКА НА ЗАПИТ І НА ПОШТУ ДОСТУПНА НА ЩОМІСЯЧНІЙ ПІДПИСЦІ
                    </div>
                    <a href={subscribeUrl} style={{ display: 'block', backgroundColor: '#2563eb', color: '#fff', textDecoration: 'none', borderRadius: 8, padding: '10px', fontSize: 12, fontWeight: 700, textAlign: 'center' }}>
                      Оформити підписку
                    </a>
                  </div>
                ) : (
                  <a
                    href={`mailto:artfinenation@gmail.com?subject=${encodeURIComponent(proposalModalData.title)}&body=${encodeURIComponent(proposalModalData.text)}`}
                    style={{
                      flex: 1, backgroundColor: '#059669', color: '#fff', textDecoration: 'none',
                      borderRadius: 8, padding: '10px', fontSize: '12px', fontWeight: 600,
                      cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                      boxSizing: 'border-box',
                    }}
                  >
                    <span>✉️</span> Написати замовнику
                  </a>
                )}
              </div>
              <button
                onClick={() => setProposalModalData(null)}
                style={{
                  width: '100%', backgroundColor: '#1e293b', color: '#94a3b8',
                  border: '1px solid #334155', borderRadius: 8, padding: '8px',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                }}
              >
                Закрити вікно
              </button>
            </div>
          </div>
        )}

        {showStatementModal && (
          <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
            <div style={{ backgroundColor: '#1e293b', borderRadius: 12, padding: 20, maxWidth: 600, width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
              <h3 style={{ margin: '0 0 16px 0', color: '#ffffff' }}>Генерація Artist Statement</h3>
              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Мова:</label>
                <select value={statementLang} onChange={e => setStatementLang(e.target.value as any)} style={{ width: '100%', padding: 8, borderRadius: 6, backgroundColor: '#0f172a', color: '#fff', border: '1px solid #334155' }}>
                  <option value="uk">Українська</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Тон:</label>
                <select value={statementTone} onChange={e => setStatementTone(e.target.value as any)} style={{ width: '100%', padding: 8, borderRadius: 6, backgroundColor: '#0f172a', color: '#fff', border: '1px solid #334155' }}>
                  <option value="neutral">Нейтральний</option>
                  <option value="professional">Професійний</option>
                  <option value="emotional">Емоційний</option>
                  <option value="short">Короткий</option>
                </select>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Додатковий опис практики (опціонально, до 500 символів):</label>
                <textarea value={statementAdditional} onChange={e => setStatementAdditional(e.target.value.slice(0, 500))} maxLength={500} rows={4} style={{ width: '100%', padding: 8, borderRadius: 6, backgroundColor: '#0f172a', color: '#fff', border: '1px solid #334155' }} placeholder="Коротко про вашу практику, поточну серію, процес..." />
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>{statementAdditional.length}/500</div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                <button disabled={statementLoading} onClick={async () => {
                  if (!userObj?.id) return
                  setStatementLoading(true)
                  try {
                    const res = await fetch('/api/generate-artist-statement', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ userId: userObj.id, language: statementLang, tone: statementTone, additionalText: statementAdditional })
                    })
                    const data = await res.json()
                    if (data.success) setGeneratedStatement(data.text)
                    else alert(data.error || 'Помилка генерації')
                  } catch (e) { alert('Помилка мережі') }
                  setStatementLoading(false)
                }} style={{ backgroundColor: '#16a34a', color: '#fff', border: 'none', padding: '10px 16px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>
                  {statementLoading ? 'Генерую...' : 'Згенерувати'}
                </button>
                <button onClick={() => setShowStatementModal(false)} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', padding: '10px 16px', borderRadius: 8, cursor: 'pointer' }}>Закрити</button>
              </div>
              {generatedStatement && (
                <div>
                  <pre style={{ whiteSpace: 'pre-wrap', backgroundColor: '#0f172a', padding: 12, borderRadius: 8, fontSize: 14, color: '#e2e8f0' }}>{generatedStatement}</pre>
                  <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    <button onClick={() => navigator.clipboard.writeText(generatedStatement)} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: 6, cursor: 'pointer' }}>Копіювати</button>
                    <button onClick={() => { const subject = encodeURIComponent('Artist Statement'); const body = encodeURIComponent(generatedStatement); window.open(`mailto:?subject=${subject}&body=${body}`) }} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: 6, cursor: 'pointer' }}>Надіслати на пошту</button>
                    <button onClick={async () => { if (!userObj?.id) return; const { error } = await supabase.from('profiles').update({ artist_statement: generatedStatement }).eq('id', userObj.id); if (!error) { alert('Збережено в профіль') } else alert(error.message) }} style={{ backgroundColor: '#16a34a', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: 6, cursor: 'pointer' }}>Зберегти в профіль</button>
                    <button onClick={() => setGeneratedStatement('')} style={{ backgroundColor: '#334155', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: 6, cursor: 'pointer' }}>Згенерувати заново</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
