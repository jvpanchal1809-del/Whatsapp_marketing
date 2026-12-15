export default function LoadingSkeleton({ label = 'Loading', variant = 'table', count = 5 }) {
  const rows = Array.from({ length: count }, (_, index) => index)

  return (
    <div className={`loading-skeleton loading-skeleton-${variant} loading-skeleton-${variant}-${count}`} role="status" aria-label={label}>
      {variant === 'metrics'
        ? rows.map((row) => <div className="skeleton-metric" key={row}><i /><i /><i /></div>)
        : variant === 'cards'
          ? rows.map((row) => <div className="skeleton-card" key={row}><i /><i /><i /><i /></div>)
          : variant === 'list' || variant === 'messages'
            ? rows.map((row) => <div className="skeleton-list-row" key={row}><i /><span><i /><i /></span></div>)
            : variant === 'page'
              ? <div className="skeleton-page"><i /><i /><i /></div>
              : rows.map((row) => <div className="skeleton-table-row" key={row}><i /><i /><i /><i /></div>)}
    </div>
  )
}
