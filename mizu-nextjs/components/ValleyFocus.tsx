import styles from "./ValleyFocus.module.css"

const subjects = ["Visit cottage", "Visit lodge", "Spin Mizu"] as const

// The scene projects each pin in CSS pixels from the same lens as the hit regions.
export function ValleyFocus() {
  return (
    <div className={styles.focus} data-focus-ui="">
      {subjects.map((name, index) => (
        <div className={styles.pin} data-pin={index} key={name}>
          <svg className={styles.leader} viewBox="0 0 64 48" preserveAspectRatio="none" fill="none" aria-hidden="true">
            <path d="M64 48 16 0H0" pathLength="100" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className={styles.point} />
          <button type="button" className={styles.subject} data-subject={index}
            aria-label={index===2 ? "Spin Mizu sculpture" : name}>
            <span>{name}</span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {index === 2
                ? <path d="M14 7a6 6 0 1 0-1.6 5M14 2.5V7H9.5" />
                : <path d="M3.5 12.5l9-9M4 3.5h8.5V12" />}
            </svg>
          </button>
        </div>
      ))}
      <button type="button" className={styles.hold} data-scan-toggle="" aria-keyshortcuts="Q"
        aria-pressed="false" aria-label="Hold Q to scan the valley" aria-describedby="scan-instructions">
        <kbd>Q</kbd> Hold to scan
      </button>
      <span className="sr-only" id="scan-instructions">
        Hold Q and select a label, or use W to cycle and E to activate.
        You can also hold this button and slide to a label to select it.
      </span>
      <span className="sr-only" data-scan-status="" role="status" />
    </div>
  )
}
