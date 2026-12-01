#!/usr/bin/env bash
# Testa a imagem publicável contra SQL Server exclusivo e descartável.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
if command -v cygpath >/dev/null 2>&1; then
  root=$(cygpath -m "$root")
  export MSYS_NO_PATHCONV=1
fi
image=${1:?Informe a imagem candidata}
export E2E_TEST_FILE=${2:-}
[[ -z "$E2E_TEST_FILE" || "$E2E_TEST_FILE" =~ ^e2e/[a-z0-9-]+\.spec\.ts$ ]] || { echo 'Arquivo E2E inválido.' >&2; exit 1; }
suffix=${GITHUB_RUN_ID:-local-$$}-${GITHUB_RUN_ATTEMPT:-1}
network=prisma-ci-e2e-$suffix
database=prisma-ci-sql-$suffix
app=prisma-ci-app-$suffix
mail_app=prisma-ci-mail-$suffix
runner=prisma-ci-browser-$suffix
# GitHub falso do modo consulta do método (HU-0002): o próprio teste o sobe dentro do runner; a API o alcança pela rede.
github_fake_port=18748
# SMTP falso da recuperação de senha, da confirmação de e-mail e dos avisos do portal: só a instância com e-mail (banco próprio) o usa, e quem o sobe é o teste, no runner.
smtp_fake_port=18749
cleanup() {
  docker rm -f "$runner" "$mail_app" "$app" "$database" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
export MSSQL_SA_PASSWORD="E2e#$(openssl rand -hex 20)"
export E2E_TEST_USER_PASSWORD="E2e#$(openssl rand -hex 20)"
export Jwt__Key=$(openssl rand -hex 32)
if [[ ${GITHUB_ACTIONS:-false} == true ]]; then
  printf '::add-mask::%s\n' "$MSSQL_SA_PASSWORD" "$E2E_TEST_USER_PASSWORD" "$Jwt__Key"
fi
docker network create "$network" >/dev/null
docker run -d --name "$database" --network "$network" \
  -e ACCEPT_EULA=Y -e MSSQL_PID=Developer -e MSSQL_SA_PASSWORD \
  mcr.microsoft.com/mssql/server:2022-latest >/dev/null
ready=false
for attempt in $(seq 1 90); do
  if docker exec -e SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" "$database" \
      /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -Q 'SELECT 1' -b -o /dev/null >/dev/null 2>&1; then
    ready=true; break
  fi
  sleep 2
done
[[ $ready == true ]] || { echo 'SQL Server E2E não ficou pronto.' >&2; exit 1; }
export ConnectionStrings__DefaultConnection="Server=$database,1433;Database=DetranKanban_E2E;User Id=sa;Password=$MSSQL_SA_PASSWORD;Encrypt=True;TrustServerCertificate=True"
export Seed__DemoPassword=$E2E_TEST_USER_PASSWORD
docker run -d --name "$app" --network "$network" \
  -e ConnectionStrings__DefaultConnection -e Jwt__Key -e Seed__DemoPassword \
  -e ASPNETCORE_ENVIRONMENT=Development -e Seed__DemoEnabled=true -e Setup__Enabled=false -e MethodGit__Enabled=true \
  -e RateLimiting__GlobalPermitLimit=10000 -e RateLimiting__AuthPermitLimit=10000 -e Serilog__MinimumLevel__Default=Warning \
  -e Ai__BridgeToken=E2E-only-cli-bridge -e Ai__BridgeUrl="http://$runner:18747/v1" -e FrontendBaseUrl=https://prisma.example.invalid \
  -e MethodGit__Enabled=true -e MethodGit__GitHubApiBaseUrl="http://$runner:$github_fake_port/" \
  -e Serilog__MinimumLevel__Override__Microsoft=Warning \
  -e Serilog__MinimumLevel__Override__Microsoft.EntityFrameworkCore.Database.Command=Warning \
  "$image" >/dev/null
ready=false
for attempt in $(seq 1 90); do
  if docker exec "$app" curl --fail --silent http://localhost:8080/health >/dev/null 2>&1; then
    ready=true; break
  fi
  sleep 2
done
[[ $ready == true ]] || { echo 'API E2E não ficou pronta.' >&2; exit 1; }
if [[ -z "$E2E_TEST_FILE" || "$E2E_TEST_FILE" =~ ^e2e/(password-reset|email-confirmation|portal-notices)\.spec\.ts$ ]]; then
  export ConnectionStrings__DefaultConnection="Server=$database,1433;Database=DetranKanban_E2E_Mail;User Id=sa;Password=$MSSQL_SA_PASSWORD;Encrypt=True;TrustServerCertificate=True"
  docker run -d --name "$mail_app" --network "$network" \
    -e ConnectionStrings__DefaultConnection -e Jwt__Key -e Seed__DemoPassword \
    -e ASPNETCORE_ENVIRONMENT=Development -e Seed__DemoEnabled=true -e Setup__Enabled=false -e MethodGit__Enabled=false \
    -e RateLimiting__GlobalPermitLimit=10000 -e RateLimiting__AuthPermitLimit=10000 -e Serilog__MinimumLevel__Default=Warning \
    -e FrontendBaseUrl="http://$mail_app:8080" \
    -e PortalEmail__Host="$runner" -e PortalEmail__Port=$smtp_fake_port -e PortalEmail__EnableSsl=false \
    -e PortalEmail__Sender=nao-responda@example.test \
    "$image" >/dev/null
  ready=false
  for attempt in $(seq 1 90); do
    if docker exec "$mail_app" curl --fail --silent http://localhost:8080/health >/dev/null 2>&1; then
      ready=true; break
    fi
    sleep 2
  done
  [[ $ready == true ]] || { echo 'API E2E com e-mail não ficou pronta.' >&2; exit 1; }
  export E2E_MAIL_APP_URL="http://$mail_app:8080"
fi
export E2E_BASE_URL="http://$app:8080"
export E2E_API_URL=$E2E_BASE_URL
export E2E_TEST_USER_EMAIL=admin@prisma.example.invalid
export E2E_AI_PROVIDER_HOST=$runner
export E2E_GITHUB_FAKE_PORT=$github_fake_port
export E2E_SMTP_FAKE_PORT=$smtp_fake_port
docker run --rm --name "$runner" --network "$network" --ipc=host \
  -e CI=true -e E2E_BASE_URL -e E2E_API_URL -e E2E_TEST_USER_EMAIL -e E2E_TEST_USER_PASSWORD -e E2E_AI_PROVIDER_HOST -e E2E_GITHUB_FAKE_PORT -e E2E_MAIL_APP_URL -e E2E_SMTP_FAKE_PORT -e E2E_TEST_FILE \
  -v "$root:/workspace" -w /workspace/src/Prisma.Workspace.Web \
  -v /workspace/src/Prisma.Workspace.Web/node_modules \
  mcr.microsoft.com/playwright:v1.62.1-noble \
  sh -c 'npm ci --no-audit && if [ -n "$E2E_TEST_FILE" ]; then npm run e2e -- "$E2E_TEST_FILE"; else npm run e2e; fi'
