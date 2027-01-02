# SIF

Sistema de Información Financiera Personal.

SIF es una aplicación enfocada en la administración financiera personal para usuarios avanzados que necesitan comprender no solamente cuánto gastan, sino el contexto completo de cada movimiento financiero.

## Objetivo

Centralizar toda la información financiera del usuario para facilitar la toma de decisiones mediante automatización, organización y análisis.

## Estado

🚧 Sprint 5 completo: perfil, miembros, categorías, reparto, contrapartes, cuentas, apartados, tarjetas, movimientos (planeados, con devoluciones, correcciones, etiquetas y archivos), cuentas por cobrar, deudas, inversiones, servicios, metas y presupuesto. Sigue el Sprint 6.

## Stack

TypeScript, Next.js (App Router), PostgreSQL 15+ en Supabase (base de datos y autenticación), Drizzle ORM, Tailwind con shadcn/ui, Vitest, Playwright y GitHub Actions. Las decisiones y sus motivos están en [docs/adr](docs/adr/README.md).

## Documentación

- [Documentos del dominio y versiones vigentes](docs/dominio/README.md)
- [Decisiones de arquitectura (ADR)](docs/adr/README.md)
- [Configurar Supabase](docs/configurar-supabase.md)
- [Publicar en Vercel](docs/publicar-en-vercel.md)
- [Guía para sesiones de IA](CLAUDE.md)

## Desarrollo local

Necesitas Node 22 y un PostgreSQL 15 o superior.

```bash
npm ci
cp .env.example .env            # ajusta DATABASE_URL
npm run db:migrate -- --shim    # sin Supabase: aplica el shim y las migraciones
npm run db:seed
npm test                        # con DATABASE_URL hacia la base "postgres"; crea y borra su propia base
npm run test:e2e                # flujos en pantalla; antes, una vez: npx playwright install chromium
npm run dev
```

## Próximas fases

- Sprint 0: crear el proyecto de Supabase y probar el inicio de sesión ([pasos](docs/configurar-supabase.md)) y publicar la app ([pasos](docs/publicar-en-vercel.md))
