import { useEffect, useState } from 'react'

export function useClusterSSE() {
  const [replicas, setReplicas] = useState([])
  const [lastEvent, setLastEvent] = useState(null)
  const [termSurge, setTermSurge] = useState(null)
  const [recoveryRun, setRecoveryRun] = useState(null)
  const [recoveryHistory, setRecoveryHistory] = useState([])

  useEffect(() => {
    const es = new EventSource('/events/cluster-status')

    es.addEventListener('cluster_status', (e) => {
      try {
        const data = JSON.parse(e.data)
        setReplicas(data.replicas || [])
      } catch {
        console.warn('SSE: failed to parse cluster_status', e.data)
      }
    })

    es.addEventListener('leader_elected', (e) => {
      try {
        setLastEvent({ type: 'leader_elected', ...JSON.parse(e.data) })
      } catch {
        setLastEvent({ type: 'leader_elected' })
      }
    })

    es.addEventListener('term_surge_detected', (e) => {
      try {
        const payload = JSON.parse(e.data)
        setTermSurge({ ...payload, active: true })
      } catch {
        setTermSurge({ active: true, reason: 'unknown' })
      }
    })

    es.addEventListener('term_surge_resolved', (e) => {
      try {
        const payload = JSON.parse(e.data)
        setTermSurge((prev) => ({ ...(prev || {}), ...payload, active: false }))
      } catch {
        setTermSurge((prev) => ({ ...(prev || {}), active: false }))
      }
    })

    es.addEventListener('chaos_recovery_started', (e) => {
      try {
        const payload = JSON.parse(e.data)
        setRecoveryRun({ ...payload, status: payload.status || 'running' })
      } catch {
        setRecoveryRun({ status: 'running', milestones: [] })
      }
    })

    es.addEventListener('chaos_recovery_milestone', (e) => {
      try {
        const payload = JSON.parse(e.data)
        setRecoveryRun((prev) => {
          if (!prev || !payload.runId || payload.runId !== prev.runId) {
            return prev
          }
          const milestones = Array.isArray(prev.milestones) ? [...prev.milestones] : []
          milestones.push({
            name: payload.milestone,
            timestamp: payload.at,
            detail: payload.detail,
          })
          return {
            ...prev,
            milestones,
            leaderId: payload.leaderId ?? prev.leaderId,
            term: payload.term ?? prev.term,
            electionMs: payload.electionMs ?? prev.electionMs,
          }
        })
      } catch {
        // ignore malformed milestone event
      }
    })

    es.addEventListener('chaos_recovery_completed', (e) => {
      try {
        const payload = JSON.parse(e.data)
        const normalized = { ...payload, status: 'completed' }
        setRecoveryRun(normalized)
        setRecoveryHistory((prev) => [normalized, ...prev].slice(0, 6))
      } catch {
        // ignore malformed completed event
      }
    })

    es.onerror = () => {
      // EventSource reconnects automatically
    }

    return () => es.close()
  }, [])

  return { replicas, lastEvent, termSurge, recoveryRun, recoveryHistory }
}
