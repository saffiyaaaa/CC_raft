package ws

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"go.uber.org/zap"
	"miniraft/gateway/leader"
)

func waitUntil(t *testing.T, timeout time.Duration, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if condition() {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("condition not met within %v", timeout)
}

func TestHandleMessageForwardsCanvasClearToLeader(t *testing.T) {
	clearCalls := make(chan string, 1)

	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/status":
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"replicaId": "replica1",
				"state":     "LEADER",
				"term":      7,
				"leaderId":  "replica1",
				"healthy":   true,
			})
		case "/clear":
			var body struct {
				UserID string `json:"userId"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			_ = r.Body.Close()
			clearCalls <- body.UserID
			w.WriteHeader(http.StatusOK)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ts.Close()

	tracker := leader.NewLeaderTracker([]leader.ReplicaConfig{{
		ID:        "replica1",
		StatusURL: ts.URL + "/status",
		ClearURL:  ts.URL + "/clear",
	}}, zap.NewNop(), nil)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	tracker.Start(ctx)

	waitUntil(t, 2*time.Second, func() bool {
		_, ok := tracker.GetLeaderConfig()
		return ok
	})

	hub := NewWSHub(tracker, zap.NewNop(), nil)
	hub.handleMessage(&Client{UserID: "user-clear"}, WSMessage{Type: "CANVAS_CLEAR"})

	select {
	case got := <-clearCalls:
		if got != "user-clear" {
			t.Fatalf("expected user-clear, got %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for clear request")
	}
}

func TestCanvasClearBuffersUntilLeaderAvailable(t *testing.T) {
	var leaderReady atomic.Bool
	clearCalls := make(chan string, 1)

	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/status":
			state := "FOLLOWER"
			leaderID := ""
			if leaderReady.Load() {
				state = "LEADER"
				leaderID = "replica1"
			}
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"replicaId": "replica1",
				"state":     state,
				"term":      9,
				"leaderId":  leaderID,
				"healthy":   true,
			})
		case "/clear":
			var body struct {
				UserID string `json:"userId"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			_ = r.Body.Close()
			clearCalls <- body.UserID
			w.WriteHeader(http.StatusOK)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ts.Close()

	tracker := leader.NewLeaderTracker([]leader.ReplicaConfig{{
		ID:        "replica1",
		StatusURL: ts.URL + "/status",
		ClearURL:  ts.URL + "/clear",
	}}, zap.NewNop(), nil)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	tracker.Start(ctx)

	hub := NewWSHub(tracker, zap.NewNop(), nil)
	hub.handleMessage(&Client{UserID: "buffered-user"}, WSMessage{Type: "CANVAS_CLEAR"})

	time.Sleep(150 * time.Millisecond)
	leaderReady.Store(true)

	select {
	case got := <-clearCalls:
		if got != "buffered-user" {
			t.Fatalf("expected buffered-user, got %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for buffered clear request")
	}
}
