package raft

import (
	"context"
	"testing"

	rafflog "miniraft/replica/log"
	proto "miniraft/replica/proto"

	"go.uber.org/zap"
	"google.golang.org/grpc"
)

type fakeSyncClient struct {
	resp *proto.SyncLogResponse
	err  error
}

func (f fakeSyncClient) RequestVote(context.Context, *proto.VoteRequest, ...grpc.CallOption) (*proto.VoteResponse, error) {
	return nil, nil
}

func (f fakeSyncClient) AppendEntries(context.Context, *proto.AppendEntriesRequest, ...grpc.CallOption) (*proto.AppendEntriesResponse, error) {
	return nil, nil
}

func (f fakeSyncClient) Heartbeat(context.Context, *proto.HeartbeatRequest, ...grpc.CallOption) (*proto.HeartbeatResponse, error) {
	return nil, nil
}

func (f fakeSyncClient) SyncLog(context.Context, *proto.SyncLogRequest, ...grpc.CallOption) (*proto.SyncLogResponse, error) {
	return f.resp, f.err
}

func TestRestoreCommitIndexUpdatesStatus(t *testing.T) {
	logger := zap.NewNop()
	raftLog := rafflog.NewRaftLog(nil, logger)
	node := NewRaftNode("replica1", nil, raftLog, nil, logger, nil)

	node.RestoreCommitIndex(7)

	if got := node.GetStatus().CommitIndex; got != 7 {
		t.Fatalf("GetStatus().CommitIndex = %d, want 7", got)
	}
}

func TestSyncFromPeersPersistsLastTermToWAL(t *testing.T) {
	dataDir := t.TempDir()
	logger := zap.NewNop()

	wal, err := rafflog.NewWAL(dataDir, logger)
	if err != nil {
		t.Fatalf("NewWAL() error = %v", err)
	}
	defer wal.Close() //nolint:errcheck

	raftLog := rafflog.NewRaftLog(wal, logger)
	node := NewRaftNode("replica1", []string{"peer1"}, raftLog, wal, logger, nil)
	node.peerClients["peer1"] = fakeSyncClient{
		resp: &proto.SyncLogResponse{
			Entries: []*proto.LogEntry{
				{
					Index:     1,
					Term:      5,
					Type:      string(rafflog.EntryTypeStroke),
					StrokeId:  "stroke-1",
					UserId:    "user-1",
					Timestamp: 1,
				},
			},
			CommitIndex: 1,
		},
	}

	node.SyncFromPeers()

	if got := node.GetTerm(); got != 5 {
		t.Fatalf("GetTerm() = %d, want 5", got)
	}

	replayed, err := wal.Replay()
	if err != nil {
		t.Fatalf("Replay() error = %v", err)
	}
	if replayed.Term != 5 {
		t.Fatalf("replayed WAL term = %d, want 5", replayed.Term)
	}
}
