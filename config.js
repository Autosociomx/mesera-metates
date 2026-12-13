// ════════════════════════════════════════════════════════════════════
// Mesera Metates — configuración de conexión a Supabase
//
// La URL ya está puesta (proyecto ConectaX). Solo falta pegar la
// ANON KEY del proyecto:
//
//   ¿De dónde se obtiene?
//   supabase.com → proyecto ConectaX (ref gizfikiwsjylemdrpvkx)
//   → Settings → API → «anon public» (Project API keys)
//
// La anon key es pública por diseño: la seguridad la pone la base
// (RLS por rol), no esconder esta llave. La service_role key JAMÁS
// va en esta app ni en ninguna página.
// ════════════════════════════════════════════════════════════════════
window.MT_CONFIG = {
  SUPABASE_URL: 'https://gizfikiwsjylemdrpvkx.supabase.co',

  // Anon key del proyecto ConectaX, pegada el 12 dic 2026 tras crear
  // las tablas mt_* (ver DESPLIEGUE.md). Es la heredada (JWT); Supabase
  // la retira a principios de 2027 — migrar entonces a la publicable
  // (sb_publishable_…) que ya quedó anotada en DESPLIEGUE.md.
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdpemZpa2l3c2p5bGVtZHJwdmt4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAyNjkzOTEsImV4cCI6MjA5NTg0NTM5MX0.SDTOM0hkvywyCLOYIBUmgnwk6hRS8ZoeQEAYYWtsjXs',
};
