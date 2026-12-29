#!/usr/bin/env bash
# Prepara un Lumus LOCAL con datos inventados para sacar pantallas. Nunca toca producción.
# Antes: `npx supabase@2.122.1 start` en el repo de Lumus (ver ../README.md).
# Uso: bash scripts/local-lumus.sh [ruta del repo de Lumus]
set -euo pipefail
LUMUS="${1:-$HOME/proyectos/Lumus}"
cd "$LUMUS"

db() { docker exec -i supabase_db_Lumus psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

# Las claves locales salen de la CLI; no se imprimen.
eval "$(npx -y supabase@2.122.1 status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
[[ "$API_URL" == http://127.0.0.1:* ]] || { echo "La base no es local: $API_URL" >&2; exit 1; }

# Mientras exista este archivo, `npm run dev` usa la base local en vez de producción.
cat > .env.development.local <<ENV
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
NEXT_PUBLIC_APP_URL=http://localhost:3100
ANTHROPIC_API_KEY=
RESEND_API_KEY=
MERCADOPAGO_ACCESS_TOKEN=
NEXT_PUBLIC_SENTRY_DSN=
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
ENV

# La CLI aplica las migraciones sin permisos para la API (docs/ONBOARDING.md de Lumus).
db <<'SQL'
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
SQL

curl -s -o /dev/null -X POST "$API_URL/auth/v1/admin/users" \
  -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"email":"tester@lumus.local","password":"lumus-local-1234","email_confirm":true}'

TERMS=$(grep -oP "TERMS_VERSION = '\K[^']+" src/lib/legal/owner.ts)
db -v terms="$TERMS" <<'SQL'
insert into user_profiles (user_id, name, onboarding_done)
  select id, 'Mora', true from auth.users where email = 'tester@lumus.local'
  and not exists (select 1 from user_profiles p where p.user_id = auth.users.id);
update user_profiles set name = 'Mora', onboarding_done = true
  where user_id = (select id from auth.users where email = 'tester@lumus.local');
insert into legal_acceptances (user_id, document, version, source)
  select id, 'terminos', :'terms', 'app' from auth.users where email = 'tester@lumus.local'
  on conflict do nothing;
insert into free_access_grants (user_id, reason, expires_at)
  select id, 'capturas', null from auth.users where email = 'tester@lumus.local'
  on conflict (user_id) do update set expires_at = null;
SQL

SUPABASE_URL="$API_URL" ANON_KEY="$ANON_KEY" SERVICE_KEY="$SERVICE_ROLE_KEY" \
  node --experimental-websocket scripts/seed-local.mjs
