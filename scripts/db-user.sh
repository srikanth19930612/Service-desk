# Sourced by the backup, off-site and drill scripts (SEC-34). Sets DB_USER, the database role they
# use on the live desk: the app's own role, never the superuser. A superuser writing to the app's
# tables would also run whatever a trigger there does, with every right in the database container.
# Until the first start after the upgrade that brought the role, there is only the superuser.
#   . scripts/db-user.sh "<compose command>"
DB_USER="$(echo "SELECT rolname FROM pg_roles WHERE rolname = 'servicedesk_app';" | $1 exec -T db psql -U servicedesk -d postgres -qAt 2> /dev/null | tr -d '\r' || true)"
[ "$DB_USER" = "servicedesk_app" ] || DB_USER="servicedesk"
