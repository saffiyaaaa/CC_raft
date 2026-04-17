import React, { useRef, useEffect, useCallback } from 'react'
import { useDrawingWS } from '../ws/useDrawingWS'
import {
  initCanvas,
  startStroke,
  continueStroke,
  endStroke,
  addCommittedStroke,
  addPendingStroke,
  confirmStroke,
  getPendingStrokes,
  removeStroke,
  clearAllStrokes,
  startRenderLoop,
  stopRenderLoop,
  setDrawingConfig,
  findStrokeAtPoint,
} from './drawing'

export default function Canvas({
  tool,
  strokeWidth,
  userInfo,
  onUserAssigned,
  onConnectionStatus,
  onLeaderInfo,
  onProvenanceSelected,
}) {
  const canvasRef = useRef(null)
  const isDrawingRef = useRef(false)
  const sendMessageRef = useRef(null)
  const userIdRef = useRef(null)

  // Per-user undo/redo stacks — each entry is { strokeId, data }
  const undoStackRef = useRef([])   // committed strokes this user owns
  const redoStackRef = useRef([])   // popped strokes available for redo

  useEffect(() => {
    setDrawingConfig(userInfo?.colour || '#ffffff', strokeWidth, tool)
  }, [tool, strokeWidth, userInfo])

  const handleMessage = useCallback((type, payload) => {
    if (!payload) return

    if (type === 'STROKE_COMMITTED') {
      const {
        strokeId,
        points,
        colour,
        width,
        strokeTool,
        userId,
        index,
        term,
        ts,
        leaderId,
        recoveryRunId,
      } = payload
      if (strokeId) {
        const data = {
          points,
          colour,
          width,
          tool: strokeTool || 'pen',
          provenance: {
            strokeId,
            userId,
            index,
            term,
            timestamp: ts,
            leaderId: leaderId || null,
            recoveryRunId: recoveryRunId || null,
          },
        }
        // confirmStroke moves the stroke from pending (70% opacity) to committed (100%).
        // For other users' strokes it just adds to committed directly.
        confirmStroke(strokeId, data)
        // Track strokes this user owns for undo.
        if (userId && userId === userIdRef.current) {
          undoStackRef.current.push({ strokeId, data })
          redoStackRef.current = [] // any new commit clears redo
        }
      }
    } else if (type === 'UNDO_COMPENSATION') {
      if (payload.strokeId) {
        removeStroke(payload.strokeId)
      }
    } else if (type === 'CANVAS_CLEARED') {
      clearAllStrokes()
      undoStackRef.current = []
      redoStackRef.current = []
      if (onProvenanceSelected) {
        onProvenanceSelected(null)
      }
    } else if (type === 'STROKE_UNDO') {
      // Also accept STROKE_UNDO (phase 1 compat)
      if (payload.strokeId) {
        removeStroke(payload.strokeId)
      }
    }
  }, [])

  const handleUserAssigned = useCallback((payload) => {
    if (onUserAssigned) onUserAssigned(payload)
    if (payload?.colour) {
      setDrawingConfig(payload.colour, strokeWidth, tool)
    }
    if (payload?.userId) {
      userIdRef.current = payload.userId
    }
  }, [onUserAssigned, strokeWidth, tool])

  const handleCanvasSync = useCallback((entries) => {
    if (!Array.isArray(entries)) return

    // Capture any locally-pending strokes before clearing — we'll re-send those
    // that the server doesn't know about yet (sent but not yet replicated).
    const localPending = getPendingStrokes()
    let clearSeen = false

    // Clear existing canvas state before replaying — critical for reconnect correctness.
    clearAllStrokes()
    undoStackRef.current = []
    redoStackRef.current = []
    if (onProvenanceSelected) {
      onProvenanceSelected(null)
    }
    const syncedIds = new Set()
    entries.forEach((entry) => {
      if (entry.type === 'CLEAR_CANVAS') {
        clearAllStrokes()
        clearSeen = true
        syncedIds.clear()
      } else if (entry.type === 'UNDO_COMPENSATION') {
        if (entry.strokeId) removeStroke(entry.strokeId)
      } else if (entry.strokeId && entry.data) {
        const data = {
          points: entry.data.points || [],
          colour: entry.data.colour,
          width: entry.data.width,
          tool: entry.data.tool || 'pen',
          provenance: {
            strokeId: entry.strokeId,
            userId: entry.userId,
            index: entry.index,
            term: entry.term,
            timestamp: entry.ts,
            leaderId: entry.leaderId || null,
            recoveryRunId: entry.recoveryRunId || null,
          },
        }
        addCommittedStroke(entry.strokeId, data)
        syncedIds.add(entry.strokeId)
      }
    })

    // Re-send any pending strokes not accounted for in the sync snapshot.
    if (!clearSeen) {
      localPending.forEach(([strokeId, data]) => {
        if (!syncedIds.has(strokeId)) {
          addPendingStroke(strokeId, data)
          sendMessageRef.current?.('STROKE_DRAW', {
            strokeId,
            points: data.points,
            colour: data.colour,
            width: data.width,
            strokeTool: data.tool,
          })
        }
      })
    }
  }, [onProvenanceSelected])

  const { sendMessage, connectionStatus, leaderInfo } = useDrawingWS({
    onMessage: handleMessage,
    onUserAssigned: handleUserAssigned,
    onCanvasSync: handleCanvasSync,
  })

  useEffect(() => {
    sendMessageRef.current = sendMessage
  }, [sendMessage])

  useEffect(() => {
    if (onConnectionStatus) onConnectionStatus(connectionStatus)
  }, [connectionStatus, onConnectionStatus])

  useEffect(() => {
    if (onLeaderInfo) onLeaderInfo(leaderInfo)
  }, [leaderInfo, onLeaderInfo])

  // Undo: pop from undoStack, push to redoStack, send STROKE_UNDO
  useEffect(() => {
    const onUndo = () => {
      const entry = undoStackRef.current.pop()
      if (!entry) return
      redoStackRef.current.push(entry)
      // Optimistically remove locally
      removeStroke(entry.strokeId)
      sendMessageRef.current?.('STROKE_UNDO', { strokeId: entry.strokeId })
    }

    // Redo: pop from redoStack, push to undoStack with a NEW strokeId, re-send as STROKE_DRAW.
    // A new strokeId is required because the Raft log already contains an UNDO_COMPENSATION
    // for the original strokeId — reusing it would create a duplicate log entry.
    const onRedo = () => {
      const entry = redoStackRef.current.pop()
      if (!entry) return
      const newStrokeId = crypto.randomUUID()
      undoStackRef.current.push({ strokeId: newStrokeId, data: entry.data })
      // Show at 70% opacity until STROKE_COMMITTED confirms it.
      addPendingStroke(newStrokeId, entry.data)
      sendMessageRef.current?.('STROKE_DRAW', {
        strokeId: newStrokeId,
        points: entry.data.points,
        colour: entry.data.colour,
        width: entry.data.width,
        strokeTool: entry.data.tool,
      })
    }

    const onClear = () => {
      sendMessageRef.current?.('CANVAS_CLEAR', {})
    }

    window.addEventListener('miniraft:undo', onUndo)
    window.addEventListener('miniraft:redo', onRedo)
    window.addEventListener('miniraft:clear', onClear)
    return () => {
      window.removeEventListener('miniraft:undo', onUndo)
      window.removeEventListener('miniraft:redo', onRedo)
      window.removeEventListener('miniraft:clear', onClear)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const cleanup = initCanvas(canvas)
    startRenderLoop(canvas)

    const selectStrokeAt = (clientX, clientY) => {
      if (!onProvenanceSelected) return
      const rect = canvas.getBoundingClientRect()
      const x = (clientX - rect.left) * (canvas.width / rect.width)
      const y = (clientY - rect.top) * (canvas.height / rect.height)
      const hit = findStrokeAtPoint(x, y, 8)
      if (!hit) {
        onProvenanceSelected(null)
        return
      }
      const p = hit.stroke.provenance || {}
      onProvenanceSelected({
        strokeId: hit.strokeId,
        userId: p.userId || null,
        index: p.index,
        term: p.term,
        timestamp: p.timestamp,
        leaderId: p.leaderId,
        recoveryRunId: p.recoveryRunId,
      })
    }

    const handleMouseUp = () => {
      if (!isDrawingRef.current) return
      isDrawingRef.current = false
      const stroke = endStroke()
      if (stroke && stroke.points.length > 0) {
        const strokeId = crypto.randomUUID()
        const data = { points: stroke.points, colour: stroke.colour, width: stroke.width, tool: stroke.tool }
        sendMessageRef.current?.('STROKE_DRAW', {
          strokeId,
          points: stroke.points,
          colour: stroke.colour,
          width: stroke.width,
          strokeTool: stroke.tool,
        })
        // Show at 70% opacity until STROKE_COMMITTED confirms it.
        addPendingStroke(strokeId, data)
      }
    }

    const handleMouseDown = () => { isDrawingRef.current = true }
    const handleClick = (e) => {
      if (isDrawingRef.current) return
      selectStrokeAt(e.clientX, e.clientY)
    }

    const handleTouchEnd = () => {
      if (!isDrawingRef.current) return
      isDrawingRef.current = false
      const stroke = endStroke()
      if (stroke && stroke.points.length > 0) {
        const strokeId = crypto.randomUUID()
        const data = { points: stroke.points, colour: stroke.colour, width: stroke.width, tool: stroke.tool }
        sendMessageRef.current?.('STROKE_DRAW', {
          strokeId,
          points: stroke.points,
          colour: stroke.colour,
          width: stroke.width,
          strokeTool: stroke.tool,
        })
        addPendingStroke(strokeId, data)
      }
    }

    const handleTouchStart = () => { isDrawingRef.current = true }

    canvas.addEventListener('mousedown', handleMouseDown)
    canvas.addEventListener('mouseup', handleMouseUp)
    canvas.addEventListener('click', handleClick)
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false })
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false })

    return () => {
      cleanup()
      stopRenderLoop()
      canvas.removeEventListener('mousedown', handleMouseDown)
      canvas.removeEventListener('mouseup', handleMouseUp)
      canvas.removeEventListener('click', handleClick)
      canvas.removeEventListener('touchstart', handleTouchStart)
      canvas.removeEventListener('touchend', handleTouchEnd)
    }
  }, [onProvenanceSelected])

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        cursor: tool === 'eraser' ? 'cell' : 'crosshair',
        touchAction: 'none',
      }}
    />
  )
}
