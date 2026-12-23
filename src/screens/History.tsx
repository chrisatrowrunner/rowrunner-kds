// History.tsx — orders this kitchen has finished, newest first. Read-only: it's
// for answering "did that go out?", so each row shows where the order is now.
import { useStore } from '../store/store'
import type { KdsOrder } from '../types'
import { HISTORY_LIMIT } from '../lib/orders'
import { seatLines } from '../lib/seat'
import { Icon } from '../components/Icon'
import { Tag } from '../components/ui'

/** Where a finished order is now — stage is set by the runner app. */
function Status({ o }: { o: KdsOrder }) {
  if (o.stage >= 4) return <Tag tone="green">Delivered</Tag>
  if (o.stage >= 2) return <Tag tone="ice">With runner</Tag>
  return <Tag tone="amber">Waiting for runner</Tag>
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function HistoryRow({ o }: { o: KdsOrder }) {
  const seat = seatLines(o.seat)
  const mins = o.readyAt == null ? null : Math.max(1, Math.round((o.readyAt - o.placedAt) / 60000))
  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 'var(--r-card)',
        padding: '14px 18px',
        boxShadow: 'var(--shadow-card)',
        border: '1px solid var(--line)',
        display: 'flex',
        gap: 20,
        alignItems: 'flex-start',
      }}
    >
      <div style={{ flex: '0 0 210px', minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: 0.6, color: 'var(--muted)', textTransform: 'uppercase' }}>
          {seat.area} · #{o.orderNo}
        </div>
        <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--navy)', letterSpacing: -0.3 }}>{seat.spot}</div>
        {o.customerName && (
          <div style={{ marginTop: 4, color: 'var(--muted)', fontSize: 14, fontWeight: 700 }}>👤 {o.customerName}</div>
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        {o.lines.map((l, i) => (
          <div key={i} style={{ fontSize: 16, lineHeight: 1.45, fontWeight: 700, color: 'var(--navy)' }}>
            {l.qty}× {l.name}
            {l.option && <span style={{ color: 'var(--muted)' }}> · {l.option}</span>}
            {l.addons.length > 0 && <span style={{ color: 'var(--ice-deep)' }}> + {l.addons.join(', ')}</span>}
          </div>
        ))}
        {o.notes && <div style={{ marginTop: 4, fontSize: 14, fontWeight: 800, color: '#92400E' }}>⚠️ {o.notes}</div>}
      </div>

      <div style={{ flex: '0 0 170px', textAlign: 'right' }}>
        <Status o={o} />
        <div style={{ marginTop: 8, fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>
          {o.readyAt == null ? `Placed ${clock(o.placedAt)}` : `Ready ${clock(o.readyAt)}`}
        </div>
        {mins != null && (
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>{mins} min after order</div>
        )}
      </div>
    </div>
  )
}

export function HistoryView() {
  const { history, historyError } = useStore()
  const message =
    history == null
      ? historyError
        ? 'Could not load order history. Trying again…'
        : 'Loading order history…'
      : history.length === 0
        ? 'No finished orders yet'
        : null

  return (
    <div className="rr-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 18 }}>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {historyError && history != null && (
          <div role="status" style={{ fontSize: 14, fontWeight: 800, color: '#92400E' }}>
            Could not refresh. This list may be out of date.
          </div>
        )}
        {message ? (
          <div style={{ textAlign: 'center', padding: '72px 24px' }}>
            <div style={{ color: 'var(--faint)', display: 'flex', justifyContent: 'center' }}>
              <Icon name="clock" size={44} sw={1.6} />
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--navy)', marginTop: 10 }}>{message}</div>
          </div>
        ) : (
          history!.map((o) => <HistoryRow key={o.id} o={o} />)
        )}
        {history != null && history.length >= HISTORY_LIMIT && (
          <div style={{ textAlign: 'center', padding: 8, fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>
            Showing the latest {HISTORY_LIMIT} orders.
          </div>
        )}
      </div>
    </div>
  )
}
