window.__ModuleLoader__.load({
  id: '@local/dsh-attention-notify',
  factory(require) {
    const React = require('react')

    const CARDS_URL = 'api/attention/cards'
    const JUMP_URL = 'api/attention/jump'
    let lastSent = ''
    let openSession = null

    const TOKENS = {
      bg: '--dsw-alias-bg-overlay',
      layer: '--dsw-alias-bg-layer-1',
      border: '--dsw-alias-border-l1',
      text: '--dsw-alias-label-primary',
      textSecondary: '--dsw-alias-label-secondary',
      brand: '--dsw-alias-brand-primary',
    }

    // Resolve any CSS color (hex / rgb / oklch / var) to #rrggbb by painting one pixel.
    function paintColor(value, fallback) {
      if (!value) return fallback
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const ctx = canvas.getContext('2d')
        if (!ctx) return fallback
        ctx.fillStyle = '#000000'
        ctx.fillStyle = value
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillRect(0, 0, 1, 1)
        const data = ctx.getImageData(0, 0, 1, 1).data
        if (data[3] === 0) return fallback
        const hex = (n) => n.toString(16).padStart(2, '0')
        return '#' + hex(data[0]) + hex(data[1]) + hex(data[2])
      } catch (e) {
        return fallback
      }
    }

    function readPalette() {
      const style = getComputedStyle(document.documentElement)
      const raw = {}
      for (const key of Object.keys(TOKENS)) {
        raw[key] = style.getPropertyValue(TOKENS[key]).trim()
      }
      const palette = {
        bg: paintColor(raw.bg, '#ffffff'),
        layer: paintColor(raw.layer, '#f7f7f8'),
        border: paintColor(raw.border, '#e4e4e7'),
        text: paintColor(raw.text, '#18181b'),
        textSecondary: paintColor(raw.textSecondary, '#71717a'),
        brand: paintColor(raw.brand, '#2563eb'),
      }
      const base = paintColor(style.getPropertyValue('--dsw-alias-bg-base').trim(), '#ffffff')
      const m = base.match(/^#(..)(..)(..)$/)
      if (m) {
        const r = parseInt(m[1], 16)
        const g = parseInt(m[2], 16)
        const b = parseInt(m[3], 16)
        palette.dark = (0.2126 * r + 0.7152 * g + 0.0722 * b) < 118
      } else {
        palette.dark = false
      }
      return palette
    }

    function Watcher(props) {
      const announceRef = React.useRef(new Set())
      const suppressedRef = React.useRef(new Set())
      const status = props.useSessionStatus((snapshot) => snapshot)
      const sessions = props.useSessions((snapshot) => snapshot)
      const titleOf = (sessionId) => {
        try {
          const summary = sessions && sessions.byId ? sessions.byId[sessionId] : undefined
          if (!summary || summary.blank) return ''
          return String(summary.title || '').trim()
        } catch (e) {
          return ''
        }
      }
      const cards = []
      try {
        if (status && typeof status.forEach === 'function') {
          status.forEach((value, sessionId) => {
            const interaction = value && value.pendingInteraction
            if (!interaction) return
            const kind = String(interaction.kind || 'approval')
            cards.push({
              key: String(sessionId) + ':' + kind,
              kind,
              sessionId: String(sessionId),
              title: titleOf(String(sessionId)),
            })
          })
        }
      } catch (e) {}
      cards.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

      const signature = cards.map((card) => card.key).join('|')

      // Which session the main view is showing, and whether this window is in front.
      // The page title is "<session title> — DeepSeek Harness", so the title prefix is
      // the one signal that says "the user is looking at THAT session".
      const [tick, setTick] = React.useState(0)

      React.useEffect(() => {
        const bump = () => setTick((value) => value + 1)
        window.addEventListener('focus', bump)
        window.addEventListener('blur', bump)
        document.addEventListener('visibilitychange', bump)
        const interval = setInterval(bump, 15000)
        return () => {
          window.removeEventListener('focus', bump)
          window.removeEventListener('blur', bump)
          document.removeEventListener('visibilitychange', bump)
          clearInterval(interval)
        }
      }, [])

      React.useEffect(() => {
        let stopped = false
        if (stopped) return

        const prefix = (() => {
          try {
            return String(document.title || '').split(' — ')[0].trim()
          } catch (e) {
            return ''
          }
        })()
        const watching = (() => {
          try {
            return document.visibilityState === 'visible' && document.hasFocus()
          } catch (e) {
            return false
          }
        })()

        const alive = new Set(cards.map((card) => card.key))
        announceRef.current.forEach((key) => {
          if (!alive.has(key)) announceRef.current.delete(key)
        })
        suppressedRef.current.forEach((key) => {
          if (!alive.has(key)) suppressedRef.current.delete(key)
        })

        const showing = cards.filter((card) => {
          if (!watching || !card.title || card.title !== prefix) return false
          // Back in that conversation: the popup is redundant, and it must not come
          // back a second time when the user leaves again without answering.
          suppressedRef.current.add(card.key)
          announceRef.current.delete(card.key)
          return true
        })
        const pending = cards.filter((card) => {
          if (showing.indexOf(card) >= 0) return false
          if (suppressedRef.current.has(card.key)) return false
          announceRef.current.add(card.key)
          return true
        })

        let payload = ''
        try {
          payload = JSON.stringify({ cards: pending.slice(0, 5), theme: readPalette() })
        } catch (e) {
          return
        }
        if (payload === lastSent) return
        lastSent = payload
        try {
          fetch(CARDS_URL + '?d=' + encodeURIComponent(payload), { cache: 'no-store' })
            .then((response) => {
              if (!response || !response.ok) lastSent = ''
            })
            .catch(() => {
              lastSent = ''
            })
        } catch (e) {
          lastSent = ''
        }
      }, [signature, tick])

      // The card is an OS window, so a click there cannot reach this page directly:
      // the Host queues the session id. A hidden window gets its timers throttled to
      // minutes, so every tick that matters also comes from focus/visibility, which
      // fire the moment the popup raises this window.
      React.useEffect(() => {
        let stopped = false
        let busy = false
        let lastId = ''

        const tick = () => {
          if (stopped || busy) return
          busy = true
          const abort = typeof AbortController === 'function' ? new AbortController() : null
          const timer = abort ? setTimeout(() => abort.abort(), 3000) : null
          fetch(JUMP_URL, { cache: 'no-store', signal: abort ? abort.signal : undefined })
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => {
              const id = data && data.jump && data.jump.sessionId
              if (!id || id === lastId || typeof openSession !== 'function') return
              lastId = id
              try {
                openSession(String(id))
              } catch (e) {
                console.warn('[attention-notify] open session failed', e)
              }
            })
            .catch(() => {})
            .then(() => {
              if (timer) clearTimeout(timer)
              busy = false
            })
        }

        const wake = () => {
          if (document.visibilityState === 'visible') tick()
        }

        // Timers are throttled hard while the window is in the background, so any real
        // interaction with the page is also used as a wake-up signal.
        const interval = setInterval(tick, 1000)
        document.addEventListener('visibilitychange', wake)
        window.addEventListener('focus', tick)
        window.addEventListener('pointerdown', tick, true)
        window.addEventListener('pointermove', tick, true)
        window.addEventListener('keydown', tick, true)
        window.addEventListener('wheel', tick, { capture: true, passive: true })
        tick()
        return () => {
          stopped = true
          clearInterval(interval)
          document.removeEventListener('visibilitychange', wake)
          window.removeEventListener('focus', tick)
          window.removeEventListener('pointerdown', tick, true)
          window.removeEventListener('pointermove', tick, true)
          window.removeEventListener('keydown', tick, true)
          window.removeEventListener('wheel', tick, true)
        }
      }, [])

      return null
    }

    return {
      inject: ['slots', 'uiWorkspace'],
      apply(ctx) {
        openSession = (sessionId) => ctx.uiWorkspace.openSession(sessionId)
        ctx.slots.inject('shell.overlay', function* () {
          yield ctx.slots.register({ name: 'shell.overlay', id: 'attention-notify' }, Watcher)
        })
      },
    }
  },
})
