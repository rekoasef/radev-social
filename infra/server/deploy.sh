#!/usr/bin/env bash
# Actualiza producción con lo último de main (fase 4, T11): git pull, build en el servidor y
# levantar (decisión 4 del plan de la fase: sin registro de imágenes). Desde la compu del operador:
#   ssh radev-oracle '~/radev-social/infra/server/deploy.sh'         # deploy (lo muestra en vivo)
#   ssh radev-oracle '~/radev-social/infra/server/deploy.sh --log'   # volver a mirar el último
# Las migraciones corren solas (servicio `migrate`, antes de web y worker). Los datos viven en el
# volumen de Postgres y en media/: un deploy no los toca.
#
# Corre suelto en el servidor (2026-12-17): si se corta la conexión, el deploy sigue y solo se deja
# de mirar. Todo queda en ~/deploy-<fecha>.log. Uno a la vez.
set -euo pipefail

# Todo adentro de funciones: bash lee el archivo entero antes de empezar, así el `git pull` que
# cambia este mismo script no lo rompe a mitad de camino.

LOG_DIR="${DEPLOY_LOG_DIR:-$HOME}"
LOCK="${LOG_DIR}/.radev-deploy.lock"
PID_FILE="${LOG_DIR}/.radev-deploy.pid"

# El deploy en sí. Corre suelto (sin terminal), con la salida al log.
deploy() {
  exec 9>"$LOCK"
  flock -n 9 || { echo "Ya hay un deploy corriendo."; exit 1; }
  echo "$$" >"$PID_FILE"

  APP_DIR="${APP_DIR:-$HOME/radev-social}"
  cd "$APP_DIR"
  compose() { docker compose -f compose.yaml -f compose.prod.yaml "$@"; }

  [ -f .env ] || { echo "Falta ${APP_DIR}/.env: corré infra/server/setup.sh."; exit 1; }
  if grep -qE '=COMPLETAR' .env; then
    echo "El .env tiene valores sin completar:"
    grep -E '=COMPLETAR' .env | cut -d= -f1 | sed 's/^/  - /'
    exit 1
  fi

  echo "== Código"
  local before after
  before=$(git rev-parse --short HEAD)
  git pull --ff-only --quiet
  after=$(git rev-parse --short HEAD)
  [ "$before" = "$after" ] && echo "Sin cambios (${after})." || echo "${before} → ${after}: $(git log -1 --format=%s)"

  echo "== Build y arranque (el primer build tarda varios minutos)"
  compose up -d --build --remove-orphans

  echo "== Limpieza de imágenes viejas y caché de construcción"
  docker image prune -f >/dev/null && echo "OK"
  # La caché acelera el próximo build, pero nunca se borra sola: llegó a 68 GB (2026-12-03).
  docker builder prune -f --max-used-space 10gb >/dev/null && echo "Caché de construcción: hasta 10 GB."

  echo "== Estado"
  compose ps --format 'table {{.Service}}\t{{.Status}}'

  local domain code=""
  domain=$(grep -E '^APP_DOMAIN=' .env | cut -d= -f2-)
  echo "== https://${domain}"
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' "https://${domain}/login" || true)
    [ "$code" = "200" ] && break
    sleep 3
  done
  if [ "$code" = "200" ]; then
    echo "OK: responde."
  else
    echo "No responde todavía (${code:-sin conexión}). Si es el primer deploy: ¿el DNS ya apunta acá?"
    echo "Logs: docker compose -f compose.yaml -f compose.prod.yaml logs --tail 50 caddy web"
    exit 1
  fi
}

# El deploy suelto, con una línea final que dice cómo terminó (para quien lo mire después). Con
# `trap` y no con `deploy || …`: dentro de un `||`, bash ignora `set -e` y un paso que falla no
# frenaría el deploy.
run_detached() {
  trap 'code=$?; if [ "$code" = 0 ]; then echo "== Terminó bien."; else echo "== Terminó con error (${code})."; fi' EXIT
  deploy
}

# Muestra un log hasta que termina su deploy (o entero, si ya terminó).
follow() {
  local log="$1" pid="${2:-}"
  if [ -z "$pid" ] && ! flock -n "$LOCK" true 2>/dev/null; then
    # Sigue corriendo: el que tiene el candado anotó su número de proceso.
    pid=$(cat "$PID_FILE" 2>/dev/null || true)
  fi
  if [ -n "$pid" ]; then tail -n +1 -f --pid="$pid" "$log"; else cat "$log"; fi
}

latest_log() { ls -t "$LOG_DIR"/deploy-*.log 2>/dev/null | head -1; }

main() {
  case "${1:-}" in
    --detached)
      run_detached
      ;;
    --log)
      local log
      log=$(latest_log)
      [ -n "$log" ] || { echo "No hay deploys anteriores."; exit 1; }
      echo "(${log})"
      follow "$log"
      grep -q '^== Terminó bien\.' "$log"
      ;;
    "")
      if ! flock -n "$LOCK" true 2>/dev/null; then
        echo "Ya hay un deploy corriendo. Para mirarlo: deploy.sh --log"
        exit 1
      fi
      local log pid
      log="${LOG_DIR}/deploy-$(date +%Y%m%d-%H%M%S).log"
      : >"$log"  # antes de soltarlo: así ya existe cuando se lo empieza a mirar
      # Suelto: su propia sesión (setsid) y sin la terminal (nohup), así sobrevive a que se corte
      # la conexión.
      nohup setsid "$0" --detached >"$log" 2>&1 </dev/null &
      pid=$!
      echo "Deploy en marcha (log: ${log}). Si se corta la conexión, sigue solo: deploy.sh --log"
      follow "$log" "$pid"
      local code=0
      wait "$pid" || code=$?
      exit "$code"
      ;;
    *)
      echo "Uso: deploy.sh [--log]"
      exit 2
      ;;
  esac
}

main "$@"
