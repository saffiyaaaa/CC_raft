import React, { useState, useCallback } from 'react'
import Toolbar from './toolbar/Toolbar'
import Canvas from './canvas/Canvas'
import ClusterPanel from './dashboard/ClusterPanel'
import { useClusterSSE } from './dashboard/useClusterSSE'

export default function App() {
  const [selectedTool, setSelectedTool] = useState('pen')
  const [strokeWidth, setStrokeWidth] = useState(4)
  const [userInfo, setUserInfo] = useState(null)
  const [connectionStatus, setConnectionStatus] = useState('connecting')
  const [leaderInfo, setLeaderInfo] = useState(null)
  const [selectedProvenance, setSelectedProvenance] = useState(null)
  const { replicas, lastEvent, termSurge, recoveryRun, recoveryHistory } = useClusterSSE()

  const handleUserAssigned = useCallback((payload) => {
    setUserInfo({ userId: payload.userId, colour: payload.colour })
  }, [])

  const handleUndo = useCallback(() => {
    window.dispatchEvent(new CustomEvent('miniraft:undo'))
  }, [])

  const handleRedo = useCallback(() => {
    window.dispatchEvent(new CustomEvent('miniraft:redo'))
  }, [])

  const handleClear = useCallback(() => {
    window.dispatchEvent(new CustomEvent('miniraft:clear'))
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: '#111827' }}>
      {/* Toolbar */}
      <Toolbar
        tool={selectedTool}
        setTool={setSelectedTool}
        strokeWidth={strokeWidth}
        setStrokeWidth={setStrokeWidth}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClear={handleClear}
        userColour={userInfo?.colour}
        connectionStatus={connectionStatus}
        leaderInfo={leaderInfo}
        termSurge={termSurge}
      />

      {/* Main content area */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Canvas area — 75% */}
        <div style={{ flex: 3, position: 'relative', background: '#1f2937', borderRight: '1px solid #374151' }}>
          <Canvas
            tool={selectedTool}
            strokeWidth={strokeWidth}
            userInfo={userInfo}
            onUserAssigned={handleUserAssigned}
            onConnectionStatus={setConnectionStatus}
            onLeaderInfo={setLeaderInfo}
            onProvenanceSelected={setSelectedProvenance}
          />
        </div>

        {/* Sidebar — 25% */}
        <div style={{ flex: 1, overflowY: 'auto', background: '#111827' }}>
          <ClusterPanel
            replicas={replicas}
            lastEvent={lastEvent}
            termSurge={termSurge}
            recoveryRun={recoveryRun}
            recoveryHistory={recoveryHistory}
            selectedProvenance={selectedProvenance}
          />
        </div>
      </div>
    </div>
  )
}
