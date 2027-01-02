# 0003 · Almacenamiento de adjuntos

**Estado:** Implementada en el Sprint 4 (EP-10 HU-13, migración 0021). Falta el visto bueno de Luna.

## Contexto

`Adjunto` guarda `RutaAlmacenamiento`, no el archivo (ModeloRelacional_v0.14). Los adjuntos son comprobantes de gastos: datos personales que no deben ser públicos.

## Decisión

- **Supabase Storage**, un bucket **privado** `adjuntos`.
- Ruta: `{perfil_id}/{transaccion_id}/{adjunto_id}-{nombre_archivo}`. El primer segmento es el perfil, así la política de Storage reusa la regla de la RLS: solo el usuario dueño del perfil lee y escribe bajo su carpeta.
- Descarga con URL firmada de corta duración (por ejemplo 60 segundos), nunca URL pública.
- Límite inicial: 10 MB por archivo; tipos PDF, JPG, PNG, HEIC y WEBP.
- Subida directa del navegador al almacén, con un permiso de un solo uso que pide el servidor con la sesión de la persona. Una acción del servidor no recibe archivos de 10 MB en Vercel. La fila se guarda cuando el archivo ya está, con el tipo y el tamaño que dice el almacén.
- Borrar un adjunto borra primero la fila y después el objeto. Si lo segundo falla, queda un archivo que nadie ve; nunca una fila sin archivo.
- Al corregir un movimiento, sus archivos pasan al movimiento correcto sin moverse de carpeta.

## Alternativas

- Cloudflare R2 o S3: más baratos a escala, pero suman un proveedor y llaves para un volumen que el MVP no tiene.
- Guardar el archivo en la base: descartado por el propio modelo.

## Consecuencias

- El bucket y su política se crean en la migración 0021. Si Supabase no lo permite desde ahí, la migración avisa y se crean a mano (`docs/configurar-supabase.md`, sección 7).
- Los respaldos de la base (ADR 0004) no incluyen los archivos; el respaldo del bucket se decide ahí.
