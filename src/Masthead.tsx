import { useEffect, useState } from 'react'

export function Wordmark() {
  return (
    <div className="brand" role="img" aria-label="Foldlist">
      <span>Fold</span>
      <img src="/mark.svg" alt="" />
      <span>List</span>
      <svg width="170" height="36" viewBox="0 0 170 36" aria-hidden="true" fill="currentColor">
        <path d="M9 34C9 29 3 26 2 19c-.5-3 2-4 4-1l3 4C9 21 6 15 5 12c-1-4 2-5 4-2l4 8c1-1-1-10-1-13 0-4 4-4 4 0l1 12c2 0 2-10 3-12 1-3 4-2 4 1l-1 14c2-1 5-8 8-6 2 1 0 4-1 6-3 4-6 8-7 14Z" />
        <path d="M132 34c-2-6-7-8-10-10-3-2-7-5-5-7 2-3 7 1 12 3l3-15c1-4 5-4 5 0l-1 13 5-14c2-5 5-3 4 1l-4 15 7-12c2-3 5-1 4 2l-6 12 6-6c3-3 5-1 3 2-1 3-9 11-9 16Z" />
      </svg>
    </div>
  )
}

export function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const hour = 30 * now.getHours() + now.getMinutes() / 2
  return (
    <time title={now.toLocaleTimeString()} aria-label={now.toLocaleTimeString()}>
      <svg
        className="clock"
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <circle cx="24" cy="24" r="19" strokeWidth="1.2" />
        {[0, 90, 180, 270].map((a) => (
          <path key={a} d="M24 1v7" transform={'rotate(' + a + ' 24 24)'} strokeWidth="1" />
        ))}
        <path strokeWidth="2.3" d="M24 24V14" transform={'rotate(' + hour + ' 24 24)'} />
        <path
          strokeWidth="1.6"
          d="M24 24V9"
          transform={'rotate(' + now.getMinutes() * 6 + ' 24 24)'}
        />
        <path
          stroke="#e23623"
          strokeWidth="1"
          d="M24 28V7"
          transform={'rotate(' + now.getSeconds() * 6 + ' 24 24)'}
        />
        <circle cx="24" cy="24" r="1.7" fill="black" stroke="none" />
      </svg>
    </time>
  )
}

const points = Array.from({ length: 48 }, (_, i) => {
  const angle = (i * Math.PI) / 24,
    r = i % 2 ? 23 : 30
  return [30 + r * Math.cos(angle), 30 + r * Math.sin(angle)].join(',')
}).join(' ')

export function Cover({ badge }: { badge: string }) {
  return (
    <div className="cover" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <div className="strip" key={i} style={{ backgroundPositionX: (i / 6) * 100 + '%' }}>
          {!i && badge && (
            <span className="burst">
              <svg viewBox="0 0 60 60" fill="#ffd72e">
                <polygon points={points} />
              </svg>
              <b>{badge}</b>
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
