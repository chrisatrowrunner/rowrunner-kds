// orders.ts — the integration seam between the KDS board and the backend.
//
// The KDS reads the shared Supabase `orders` table and owns two kitchen
// timestamps on each row:
//   • confirm(id) → sets confirmed_at = now  (moves New → Preparing)
//   • ready(id)   → sets ready_at = now      (leaves the board; runner can claim)
//
// The board only ever shows orders the kitchen hasn't finished: ready_at is null
// AND stage < 4. Split into columns client-side by whether confirmed_at is set.
//
// A local in-memory mock (createMockApi) is kept for offline/dev work and is
// used automatically when Supabase env vars are absent (or VITE_USE_MOCK=1).
import type { KdsOrder } from '../types'
import { getSupabase, hasSupabase } from './supabase'

/** Everything the kitchen board needs from the backend. */
export interface KdsApi {
  /** Orders still on the kitchen board (ready_at null, stage < 4), oldest-first. */
  listBoard(): Promise<KdsOrder[]>
  /** Orders the kitchen has finished (ready or delivered), newest-first. */
  listHistory(): Promise<KdsOrder[]>
  /** Accept a new ticket: sets confirmed_at = now. Moves it New → Preparing. */
  confirm(orderId: string): Promise<void>
  /** Food is up: sets ready_at = now. Removes it from the board for a runner. */
  ready(orderId: string): Promise<void>
  /** Live updates — fires the full board set whenever anything changes. */
  subscribe(onChange: (orders: KdsOrder[]) => void): () => void
}

const byAge = (a: KdsOrder, b: KdsOrder) => a.placedAt - b.placedAt

/** How many finished orders the History tab loads. */
export const HISTORY_LIMIT = 100

const USE_MOCK = !!import.meta.env.VITE_USE_MOCK

// ── Supabase implementation (default when env vars are set) ───
// Explicit column list — NEVER select `code` (the handoff code is hidden from
// the table API by column-level grants; it's only verified via deliver_order).
const COLS =
  'id, order_no, customer_name, notes, seat, lines, placed_at, stage, confirmed_at, ready_at'

/** Raw `orders` table row (snake_case) → KdsOrder (camelCase). */
type OrderRow = {
  id: string
  order_no: number
  customer_name: string | null
  notes: string | null
  seat: KdsOrder['seat']
  lines: KdsOrder['lines'] | null
  placed_at: string
  stage: KdsOrder['stage']
  confirmed_at: string | null
  ready_at: string | null
}
function rowToOrder(r: OrderRow): KdsOrder {
  return {
    id: r.id,
    orderNo: r.order_no,
    customerName: r.customer_name,
    notes: r.notes,
    seat: r.seat,
    lines: r.lines ?? [],
    placedAt: new Date(r.placed_at).getTime(),
    stage: r.stage,
    confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).getTime() : null,
    readyAt: r.ready_at ? new Date(r.ready_at).getTime() : null,
  }
}

/**
 * The venue this kitchen serves. The `orders` table is shared across venues, so
 * the board is scoped to it — otherwise unfinished orders from a past event
 * (e.g. NYC Tech Week) clog this event's board. Unset → all venues.
 */
const VENUE_ID: string | undefined = import.meta.env.VITE_VENUE_ID || undefined

/** The event (game) this kitchen serves. Unset → all events at the venue. */
const EVENT_ID: string | undefined = import.meta.env.VITE_EVENT_ID || undefined

function createSupabaseApi(): KdsApi {
  const sb = getSupabase()
  const listBoard = async () => {
    // On the board = not yet ready and not yet delivered.
    let q = sb.from('orders').select(COLS).is('ready_at', null).lt('stage', 4)
    if (VENUE_ID) q = q.eq('venue_id', VENUE_ID)
    if (EVENT_ID) q = q.eq('event_id', EVENT_ID)
    const { data, error } = await q.order('placed_at', { ascending: true })
    if (error) throw error
    return (data as unknown as OrderRow[]).map(rowToOrder)
  }
  const listHistory = async () => {
    // Everything that has left the board: the exact opposite of listBoard.
    let q = sb.from('orders').select(COLS).or('ready_at.not.is.null,stage.gte.4')
    if (VENUE_ID) q = q.eq('venue_id', VENUE_ID)
    if (EVENT_ID) q = q.eq('event_id', EVENT_ID)
    const { data, error } = await q
      .order('ready_at', { ascending: false, nullsFirst: false })
      .order('placed_at', { ascending: false })
      .limit(HISTORY_LIMIT)
    if (error) throw error
    return (data as unknown as OrderRow[]).map(rowToOrder)
  }
  return {
    listBoard,
    listHistory,
    async confirm(orderId) {
      // .is('confirmed_at', null) keeps it idempotent — a second tap changes nothing.
      const { error } = await sb
        .from('orders')
        .update({ confirmed_at: new Date().toISOString() })
        .eq('id', orderId)
        .is('confirmed_at', null)
      if (error) throw error
    },
    async ready(orderId) {
      const { error } = await sb
        .from('orders')
        .update({ ready_at: new Date().toISOString() })
        .eq('id', orderId)
        .is('ready_at', null)
      if (error) throw error
    },
    subscribe(onChange) {
      listBoard().then(onChange).catch(() => {})
      const ch = sb
        .channel('kds-orders')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
          listBoard().then(onChange).catch(() => {})
        })
        .subscribe()
      return () => {
        sb.removeChannel(ch)
      }
    },
  }
}

// ── Mock implementation (offline / no Supabase env) ──────────
// In-memory store that streams a new order every so often — for dev only.
function makeMockOrder(n: number): KdsOrder {
  // Al Nassr vs. Al Riyadh demo items + made-up numbered seats.
  const menus = [
    [{ name: 'Chicken Shawarma', qty: 2, option: 'Spicy', addons: [] }],
    [
      { name: 'Classic Beef Burger', qty: 1, option: null, addons: [] },
      { name: 'Fries', qty: 1, option: null, addons: [] },
    ],
    [{ name: 'Chicken Kabsa Box', qty: 1, option: null, addons: [] }],
    [
      { name: 'Beef Sambousek', qty: 2, option: null, addons: [] },
      { name: 'Arabic Coffee', qty: 2, option: null, addons: [] },
    ],
  ]
  const seats = [
    { section: 'G12', row: '10', seat: '19' },
    { section: 'A3', row: '15', seat: '22' },
    { section: 'B7', row: '2', seat: '11' },
    { section: 'D5', row: '21', seat: '3' },
    { section: 'G12', row: '4', seat: '7' },
  ]
  const names = ['Alex Rivera', 'Jordan Lee', 'Sam Patel', 'Casey Nguyen', null]
  const notes = ['No onions please', 'Nut allergy', null, null, null]
  return {
    id: 'mock_' + n + '_' + (n * 2654435761 % 100000),
    orderNo: 4900 + n,
    customerName: names[n % names.length],
    notes: notes[n % notes.length],
    seat: seats[n % seats.length],
    lines: menus[n % menus.length],
    placedAt: Date.now() - (n % 4) * 45000,
    stage: 1,
    confirmedAt: null,
    readyAt: null,
  }
}

function createMockApi(): KdsApi {
  const ago = (min: number) => Date.now() - min * 60000
  let orders: KdsOrder[] = [
    ...[0, 1, 2].map(makeMockOrder),
    // already finished, so the History tab has something to show
    { ...makeMockOrder(3), id: 'mock_done_1', orderNo: 4899, placedAt: ago(14), confirmedAt: ago(13), readyAt: ago(6), stage: 2 },
    { ...makeMockOrder(1), id: 'mock_done_2', orderNo: 4898, placedAt: ago(31), confirmedAt: ago(30), readyAt: ago(22), stage: 4 },
  ]
  let seq = 3
  const subs = new Set<(o: KdsOrder[]) => void>()
  let timer: ReturnType<typeof setInterval> | null = null

  const board = () => orders.filter((o) => o.readyAt == null && o.stage < 4).sort(byAge)
  const emit = () => {
    const snap = board()
    subs.forEach((fn) => fn(snap))
  }
  const start = () => {
    if (timer) return
    timer = setInterval(() => {
      orders = [...orders, makeMockOrder(seq++)]
      emit()
    }, 15000 + Math.floor((seq % 5) * 1000))
  }
  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const find = (id: string) => orders.find((x) => x.id === id)

  return {
    async listBoard() {
      return board()
    },
    async listHistory() {
      return orders
        .filter((o) => o.readyAt != null || o.stage >= 4)
        .sort((a, b) => (b.readyAt ?? 0) - (a.readyAt ?? 0))
        .map((o) => ({ ...o }))
        .slice(0, HISTORY_LIMIT)
    },
    async confirm(orderId) {
      const o = find(orderId)
      if (o && o.confirmedAt == null) o.confirmedAt = Date.now()
      emit()
    },
    async ready(orderId) {
      const o = find(orderId)
      if (o && o.readyAt == null) o.readyAt = Date.now()
      emit()
    },
    subscribe(onChange) {
      subs.add(onChange)
      start()
      onChange(board())
      return () => {
        subs.delete(onChange)
        if (subs.size === 0) stop()
      }
    },
  }
}

/** Supabase when configured; else the local mock (offline dev). */
export function createKdsApi(): KdsApi {
  if (hasSupabase && !USE_MOCK) return createSupabaseApi()
  return createMockApi()
}

/** True when no real auth backend is configured (drives the login demo hint). */
export const isMockMode = !hasSupabase || USE_MOCK
