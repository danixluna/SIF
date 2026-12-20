# 0003 · Almacenamiento de adjuntos

**Estado:** Propuesta. Se implementa con EP-10 (adjuntos de transacción, Sprint 4).

## Contexto

`Adjunto` guarda `RutaAlmacenamiento`, no el archivo (ModeloRelacional_v0.14). Los adjuntos son comprobantes de gastos: datos personales que no deben ser públicos.

## Propuesta

- **Supabase Storage**, un bucket **privado** `adjuntos`.
- Ruta: `{perfil_id}/{transaccion_id}/{adjunto_id}-{nombre_archivo}`. El primer segmento es el perfil, así la política de Storage reusa la regla de la RLS: solo el usuario dueño del perfil lee y escribe bajo su carpeta.
- Descarga con URL firmada de corta duración (por ejemplo 60 segundos), nunca URL pública.
- Límite inicial: 10 MB por archivo; tipos PDF, JPG, PNG, HEIC y WEBP.
- Borrar un adjunto borra la fila y el objeto en la misma operación del servidor.

## Alternativas

- Cloudflare R2 o S3: más baratos a escala, pero suman un proveedor y llaves para un volumen que el MVP no tiene.
- Guardar el archivo en la base: descartado por el propio modelo.

## Consecuencias

- La política de Storage se escribe en una migración cuando llegue EP-10.
- Los respaldos de la base (ADR 0004) no incluyen los archivos; el respaldo del bucket se decide ahí.
