.PHONY: proto build up down logs clean

GOPATH := $(shell go env GOPATH)
PATH := $(PATH):$(GOPATH)/bin

proto:
	protoc --go_out=replica/proto --go_opt=paths=source_relative \
	       --go-grpc_out=replica/proto --go-grpc_opt=paths=source_relative \
	       -I=replica/proto replica/proto/raft.proto
	@echo "Proto stubs generated"

build:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml build

up:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

down:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml down

logs:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml logs -f

clean:
	docker compose -f docker-compose.yml -f docker-compose.dev.yml down -v
	rm -rf logs/replica1/* logs/replica2/* logs/replica3/*
	find . -name "tmp" -type d -exec rm -rf {} + 2>/dev/null || true

test-replica:
	cd replica && go test ./...

test-gateway:
	cd gateway && go test ./...
