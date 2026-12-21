-- Service flags belong to the whole installation. Every session may read them, and the
-- worker records its heartbeat as studio_app. Anything else, above all the service-wide
-- publishing switch, is the owner's to write.
-- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
REVOKE DELETE ON service_flags FROM studio_app;
ALTER TABLE service_flags ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_flags_read ON service_flags FOR SELECT USING (true);
CREATE POLICY service_flags_heartbeat_insert ON service_flags FOR INSERT TO studio_app
  WITH CHECK (key LIKE 'publisher\_heartbeat:%');
CREATE POLICY service_flags_heartbeat_update ON service_flags FOR UPDATE TO studio_app
  USING (key LIKE 'publisher\_heartbeat:%') WITH CHECK (key LIKE 'publisher\_heartbeat:%');
