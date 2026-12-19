# 0009 · Inicio de sesión con Supabase Auth

**Estado:** Propuesta. Aplicada en `src/proxy.ts`, `src/lib/supabase`, `src/app/entrar` y `db/migrations/0010_usuario_desde_auth.sql`.

## Contexto

RT-01: un usuario administra un perfil y los miembros no inician sesión. El stack (Plan v0.8, 3.1) usa Supabase Auth. SIF es para un hogar, no un servicio abierto al público, y el repositorio es público.

## Decisión

- **Correo y contraseña** con Supabase Auth, desde una acción del servidor (`signInWithPassword`). Sin registro en la app: las cuentas se crean en el panel de Supabase y el registro público se desactiva (`docs/configurar-supabase.md`).
- **Sesión en cookies** con `@supabase/ssr`. `src/proxy.ts` (el antiguo middleware de Next.js) renueva la sesión en cada petición, la valida con `getUser()` y manda a `/entrar` a quien no la tenga. Solo `/entrar` y `/auth/*` se abren sin sesión; después de entrar solo se redirige a rutas internas.
- **Usuario:** `trg_usuario_desde_auth` crea la fila de `usuario` con el mismo Id en cuanto existe la cuenta de Auth. El perfil y los miembros se crean en EP-1 (Sprint 1).
- **Consultas a nombre de la persona:** desde el navegador y los componentes del servidor, con el cliente de Supabase y la llave anónima (aplica la RLS). Desde el servidor con Drizzle, siempre dentro de `comoUsuario(db, usuarioId, …)` (`src/db/sesion.ts`), que cambia al rol `authenticated` con el `sub` de la sesión; así la RLS también aplica aunque `DATABASE_URL` sea de dueño. El `usuarioId` sale de `supabase.auth.getUser()` en el servidor, nunca de lo que mande el navegador.
- Sin Supabase configurado, la app no falla: `/entrar` dice qué falta. Así el build y la CI no necesitan llaves.

## Alternativas

- Enlace mágico por correo: menos contraseñas, pero depende del correo para cada entrada y del límite de envíos del plan gratuito. Se puede agregar después.
- Registro abierto: descartado; cualquiera podría crear cuentas en un sistema personal.

## Consecuencias

- Recuperar la contraseña, cambiarla y la verificación en dos pasos quedan para después del MVP o para el panel de Supabase.
- Crear el proyecto de Supabase, el usuario y las llaves es del dueño del producto (`docs/configurar-supabase.md`).
