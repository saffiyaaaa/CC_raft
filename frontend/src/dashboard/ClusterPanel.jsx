import React from 'react'
import NodeCard from './NodeCard'

// Default replica list shown while connecting. Replaced dynamically once the
// cluster reports its actual membership via the SSE cluster_status event.
const DEFAULT_REPLICA_IDS = ['replica1', 'replica2', 'replica3', 'replica4']

export default function ClusterPanel({ replicas = [], lastEvent, termSurge, recoveryRun, recoveryHistory = [], selectedProvenance }) {

  // Map replicas array to a lookup by replicaId
  const replicaMap = {}
  replicas.forEach((r) => {
    if (r.replicaId) replicaMap[r.replicaId] = r
  })

  const isEmpty = replicas.length === 0

  // Derive the ordered node list from live SSE data when available,
  // falling back to the defaults while the cluster is still connecting.
  const displayIds = isEmpty
    ? DEFAULT_REPLICA_IDS
    : [...replicas.map((r) => r.replicaId)].sort()

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        padding: '12px',
        gap: '12px',
        overflowY: 'auto',
      }}
    >
      {/* Panel header */}
      <div>
        <h2 className="text-white font-bold text-base">Cluster Status</h2>
        <p className="text-gray-500 text-xs mt-0.5">RAFT consensus nodes</p>
      </div>

      {/* Connecting message */}
      {isEmpty && (
        <div className="bg-gray-800 rounded-lg p-3 border border-gray-700 text-center">
          <p className="text-gray-400 text-sm">Connecting to cluster...</p>
          <div className="mt-2 flex justify-center">
            <div
              style={{
                width: 20,
                height: 20,
                border: '2px solid #4B5563',
                borderTopColor: '#6B7280',
                borderRadius: '50%',
                animation: 'spin 1s linear infinite',
              }}
            />
          </div>
        </div>
      )}

      {/* Node cards — renders one card per replica reported by the cluster */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {displayIds.map((id) => (
          <NodeCard key={id} status={isEmpty ? null : (replicaMap[id] || { replicaId: id, healthy: false, state: 'UNKNOWN' })} />
        ))}
      </div>

      {/* Last event notification */}
      {lastEvent && (
        <div
          className="rounded-lg p-3 border text-xs bg-green-900 border-green-600 text-green-200"
        >
          <div className="font-bold uppercase tracking-wide mb-1">Leader Elected</div>
          {lastEvent.leaderId && (
            <div>New leader: <span className="font-mono text-green-300">{lastEvent.leaderId}</span></div>
          )}
          {lastEvent.term != null && (
            <div>Term: <span className="font-mono">{lastEvent.term}</span></div>
          )}
        </div>
      )}

      {termSurge && (
        <div
          className={'rounded-lg p-3 border text-xs ' + (termSurge.active
            ? 'bg-red-950 border-red-700 text-red-200'
            : 'bg-gray-800 border-gray-700 text-gray-300')}
        >
          <div className="font-bold uppercase tracking-wide mb-1">Term Surge</div>
          <div>Reason: <span className="font-mono">{termSurge.reason || termSurge.previousReason || 'n/a'}</span></div>
          {termSurge.maxDelta != null && (
            <div>Max delta: <span className="font-mono">{termSurge.maxDelta}</span></div>
          )}
          {termSurge.termSpread != null && (
            <div>Term spread: <span className="font-mono">{termSurge.termSpread}</span></div>
          )}
          {!termSurge.active && termSurge.durationMs != null && (
            <div>Resolved in: <span className="font-mono">{termSurge.durationMs}ms</span></div>
          )}
        </div>
      )}

      {recoveryRun && (
        <div className="rounded-lg p-3 border text-xs bg-sky-950 border-sky-700 text-sky-100">
          <div className="font-bold uppercase tracking-wide mb-1">Recovery Run</div>
          <div>Run: <span className="font-mono">{recoveryRun.runId || 'n/a'}</span></div>
          <div>Status: <span className="font-mono">{recoveryRun.status || 'running'}</span></div>
          {recoveryRun.target && <div>Target: <span className="font-mono">{recoveryRun.target}</span></div>}
          {recoveryRun.mode && <div>Mode: <span className="font-mono">{recoveryRun.mode}</span></div>}
          {recoveryRun.leaderId && <div>Leader: <span className="font-mono">{recoveryRun.leaderId}</span></div>}
          {recoveryRun.term != null && <div>Term: <span className="font-mono">{recoveryRun.term}</span></div>}
          {recoveryRun.electionMs != null && recoveryRun.electionMs > 0 && (
            <div>Election: <span className="font-mono">{recoveryRun.electionMs}ms</span></div>
          )}
          {recoveryRun.recoveryMs != null && recoveryRun.recoveryMs > 0 && (
            <div>Recovery: <span className="font-mono">{recoveryRun.recoveryMs}ms</span></div>
          )}
          {recoveryRun.bufferedDuringRun != null && (
            <div>Buffered: <span className="font-mono">{recoveryRun.bufferedDuringRun}</span></div>
          )}
          {recoveryRun.droppedDuringRun != null && (
            <div>Dropped: <span className="font-mono">{recoveryRun.droppedDuringRun}</span></div>
          )}
          {recoveryRun.commitLatencyP95Ms != null && recoveryRun.commitLatencyP95Ms > 0 && (
            <div>Commit p95: <span className="font-mono">{recoveryRun.commitLatencyP95Ms}ms</span></div>
          )}
          {Array.isArray(recoveryRun.milestones) && recoveryRun.milestones.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <div className="text-sky-300 font-semibold" style={{ marginBottom: 4 }}>Milestones</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {recoveryRun.milestones.slice(-5).map((m, idx) => (
                  <div key={`${m.name}-${idx}`} className="font-mono text-[11px]">
                    {m.name} @ {m.timestamp}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {selectedProvenance && (
        <div className="rounded-lg p-3 border text-xs bg-violet-950 border-violet-700 text-violet-100">
          <div className="font-bold uppercase tracking-wide mb-1">Stroke Provenance</div>
          <div>Stroke: <span className="font-mono">{selectedProvenance.strokeId}</span></div>
          {selectedProvenance.userId && <div>User: <span className="font-mono">{selectedProvenance.userId}</span></div>}
          {selectedProvenance.term != null && <div>Term: <span className="font-mono">{selectedProvenance.term}</span></div>}
          {selectedProvenance.index != null && <div>Index: <span className="font-mono">{selectedProvenance.index}</span></div>}
          {selectedProvenance.timestamp != null && <div>Timestamp: <span className="font-mono">{selectedProvenance.timestamp}</span></div>}
          {selectedProvenance.leaderId && <div>Leader: <span className="font-mono">{selectedProvenance.leaderId}</span></div>}
          {selectedProvenance.recoveryRunId && <div>Recovery run: <span className="font-mono">{selectedProvenance.recoveryRunId}</span></div>}
        </div>
      )}

      {recoveryHistory.length > 0 && (
        <div className="rounded-lg p-3 border text-xs bg-gray-900 border-gray-700 text-gray-300">
          <div className="font-bold uppercase tracking-wide mb-1">Recent Recovery Runs</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {recoveryHistory.slice(0, 3).map((run) => (
              <div key={run.runId} className="font-mono text-[11px]">
                {run.runId} • {run.recoveryMs || 0}ms • leader {run.leaderId || 'n/a'}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Spin keyframe injected inline */}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
