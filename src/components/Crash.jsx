import { Component } from 'react'

// A page that came from an older build of the app can no longer find its pieces once a new build is live.
const STALE = /dynamically imported module|Importing a module script failed|error loading dynamically imported|Failed to fetch dynamically/i
const RELOADED = 'stepwise:reloaded-for-update'

// Catches a crash anywhere below it, so the app never goes blank: it says so and offers a way back.
export default class Crash extends Component {
  state = { error: null }

  componentDidMount() {
    // The reload for an update worked if the app is still up a little later, so a later update in this tab may reload again.
    this.settled = setTimeout(() => sessionStorage.removeItem(RELOADED), 10000)
  }

  componentWillUnmount() {
    clearTimeout(this.settled)
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error(error, info?.componentStack)
    // An old page after an update: load the new build once. If that still fails, the page below shows.
    if (STALE.test(String(error?.message)) && !sessionStorage.getItem(RELOADED)) {
      sessionStorage.setItem(RELOADED, '1')
      location.reload()
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <main className="crash" role="alert">
        <h1>Something went wrong</h1>
        <div className="list">
          <button className="li accent" onClick={() => { sessionStorage.removeItem(RELOADED); location.assign('/') }}>Back to Home</button>
          <button className="li accent" onClick={() => location.reload()}>Reload</button>
          <details className="li crash-details">
            <summary>Details</summary>
            <p>{String(error?.message || error)}</p>
          </details>
        </div>
      </main>
    )
  }
}
