// One look for every screen that waits on work it can measure (charting the
// world, reading a post): a title, one muted line with the stage and the
// percentage, and a bar. Three text styles at most, and the bar is the accent.
export default function LoadProgress({ title, line, pct, label }) {
  return (
    <div className="load-progress">
      <p className="load-title">{title}</p>
      <div className="load-line"><span>{line}</span><span>{pct}%</span></div>
      <div className="load-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i style={{ width: `${pct}%` }} /></div>
    </div>
  )
}
