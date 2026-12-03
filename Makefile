# RND — Procurement & To-Do OS tim R&D
# make dev / make seed ARGS="..." / make test / make import ARGS="..."

BUN := bun

.PHONY: help install dev start test check seed import template db-reset health reset-pass

help: ## Daftar perintah
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## pasang dependensi
	$(BUN) install

dev: ## jalankan dev server (http://localhost:4025)
	$(BUN) run dev

start: ## jalankan production mode
	$(BUN) run start

test: ## jalankan semua test
	$(BUN) test

check: ## typecheck + test
	$(BUN) x tsc --noEmit && $(BUN) test

seed: ## bikin user: make seed ARGS="email pass admin"
	$(BUN) run seed $(ARGS)

reset-pass: ## reset password user: make reset-pass EMAIL=email [GEN=1]
	@if [ -z "$(EMAIL)" ]; then echo "Pemakaian: make reset-pass EMAIL=<email> [GEN=1]"; exit 1; fi
	@if [ "$(GEN)" = "1" ]; then \
		$(BUN) run src/reset-pass.ts $(EMAIL) --gen; \
	else \
		printf 'Password baru (input hidden): '; \
		read -rsp pw; printf '\n'; \
		RND_NEW_PASSWORD="$$pw" $(BUN) run src/reset-pass.ts $(EMAIL); \
	fi

import: ## import data: make import ARGS="fixtures/rekap-asli.xlsx"
	$(BUN) run import $(ARGS)

template: ## generate template xlsx canonical
	$(BUN) run template

db-reset: ## HAPUS database lokal (hati-hati!)
	rm -f rnd.db && @echo "rnd.db dihapus — boot berikutnya bikin schema baru"

health: ## cek server hidup
	curl -s localhost:4025/healthz
