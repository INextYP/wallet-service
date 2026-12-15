.PHONY: up up-d down logs ps

up:
	docker compose up --build

up-d:
	docker compose up --build -d

down:
	docker compose down --remove-orphans -v

logs:
	docker compose logs -f

ps:
	docker compose ps
