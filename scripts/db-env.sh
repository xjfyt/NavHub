# Sourced by backup.sh and restore.sh. An explicit target must win over .env.
# Only read database settings. Do not execute shell commands from dotenv files.
if [[ -f "${here}/../.env" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    [[ "$line" =~ ^[[:space:]]*(PG_HOST|PG_PORT|PG_USER|PG_PASSWORD|PG_DATABASE)=(.*)$ ]] || continue
    key=${BASH_REMATCH[1]}
    value=${BASH_REMATCH[2]}
    [[ -z "${!key+x}" ]] || continue
    case "$value" in
      \"*\") value=${value:1:${#value}-2} ;;
      \'*\') value=${value:1:${#value}-2} ;;
    esac
    export "$key=$value"
  done < "${here}/../.env"
fi
PG_HOST="${PG_HOST:-localhost}"
PG_PORT="${PG_PORT:-5432}"
PG_USER="${PG_USER:-navhub}"
PG_DATABASE="${PG_DATABASE:-navhub}"
export PG_USER PG_DATABASE
