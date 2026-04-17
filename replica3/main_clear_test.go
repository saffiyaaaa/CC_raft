package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	rafflog "miniraft/replica/log"
	"miniraft/replica/raft"

	"go.uber.org/zap"
)

func newLeaderTestNode() (*raft.RaftNode, *rafflog.RaftLog) {
	logger := zap.NewNop()
	raftLog := rafflog.NewRaftLog(nil, logger)
	node := raft.NewRaftNode("replica1", nil, raftLog, nil, logger, nil)
	node.BecomeLeader()
	return node, raftLog
}

func TestClearHandlerRejectsInvalidRequests(t *testing.T) {
	node, _ := newLeaderTestNode()
	defer node.Stop()

	handler := clearHandler(node, zap.NewNop())

	getReq := httptest.NewRequest(http.MethodGet, "/clear", nil)
	getRR := httptest.NewRecorder()
	handler.ServeHTTP(getRR, getReq)
	if getRR.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 for GET, got %d", getRR.Code)
	}

	badReq := httptest.NewRequest(http.MethodPost, "/clear", bytes.NewBufferString("{"))
	badRR := httptest.NewRecorder()
	handler.ServeHTTP(badRR, badReq)
	if badRR.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for malformed body, got %d", badRR.Code)
	}
}

func TestClearHandlerReplicatesEntryAndAppearsInEntries(t *testing.T) {
	node, raftLog := newLeaderTestNode()
	defer node.Stop()

	handler := clearHandler(node, zap.NewNop())
	body := bytes.NewBufferString(`{"userId":"user-clear"}`)
	req := httptest.NewRequest(http.MethodPost, "/clear", body)
	rr := httptest.NewRecorder()

	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rr.Code)
	}

	var committed rafflog.LogEntry
	if err := json.NewDecoder(rr.Body).Decode(&committed); err != nil {
		t.Fatalf("failed to decode clear response: %v", err)
	}
	if committed.Type != rafflog.EntryTypeClear {
		t.Fatalf("expected type %q, got %q", rafflog.EntryTypeClear, committed.Type)
	}
	if committed.UserID != "user-clear" {
		t.Fatalf("expected user-clear, got %q", committed.UserID)
	}
	if committed.StrokeID != "" {
		t.Fatalf("expected empty strokeId, got %q", committed.StrokeID)
	}

	entriesReq := httptest.NewRequest(http.MethodGet, "/entries", nil)
	entriesRR := httptest.NewRecorder()
	entriesHandler(raftLog, zap.NewNop()).ServeHTTP(entriesRR, entriesReq)

	if entriesRR.Code != http.StatusOK {
		t.Fatalf("expected entries 200, got %d", entriesRR.Code)
	}

	var committedEntries []rafflog.LogEntry
	if err := json.NewDecoder(entriesRR.Body).Decode(&committedEntries); err != nil {
		t.Fatalf("failed to decode entries response: %v", err)
	}
	if len(committedEntries) != 1 {
		t.Fatalf("expected 1 committed entry, got %d", len(committedEntries))
	}
	if committedEntries[0].Type != rafflog.EntryTypeClear {
		t.Fatalf("expected entries type %q, got %q", rafflog.EntryTypeClear, committedEntries[0].Type)
	}
}
