# Publicar SIF en Vercel con `sif.alunar.mx`

Pasos que hace el dueño del producto (ADR 0005). La aplicación corre en Vercel; IONOS solo aporta el dominio. El sitio y el correo de `alunar.mx` no cambian, porque únicamente se agrega un registro para `sif`.

Los nombres de los botones se tomaron de la documentación de cada servicio el 1-ene-2027; pueden variar un poco.

## Antes de empezar

- La base ya está migrada y tu usuario existe en Supabase, con el registro abierto apagado ([Configurar Supabase](configurar-supabase.md), pasos 3 y 4).
- Ten a la mano los dos valores públicos de Supabase. En el [panel de Supabase](https://supabase.com/dashboard), abre el proyecto y pulsa **Connect**: ahí están la URL del proyecto y la llave pública (`sb_publishable_…`). La llave también está en **Settings → API Keys**.

## 1. Vercel: crear la cuenta y el proyecto

1. Entra a [vercel.com/signup](https://vercel.com/signup), elige el plan **Hobby** (gratuito, para uso personal) y continúa con **GitHub**, con la cuenta `danixluna`.
2. Abre [vercel.com/new](https://vercel.com/new). En la lista de repositorios busca `sif` y pulsa **Import**. Si no aparece, pulsa **Adjust GitHub App Permissions** (o **Configure GitHub App**), agrega el repositorio y guarda.
3. Deja **Framework Preset** en Next.js y no cambies la carpeta raíz ni los comandos.
4. En **Environment Variables** agrega estas dos, **antes** de publicar:

   | Nombre | Valor |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | la URL del proyecto de Supabase |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | la llave pública, `sb_publishable_…` |

   No agregues la llave secreta (`sb_secret_…`): la aplicación no la usa. `DATABASE_URL` se agrega en la sección 6.
5. Pulsa **Deploy**. Al terminar, abre la dirección `….vercel.app` que te da: debe mostrar "Entrar a SIF" sin avisos de configuración.
6. En el proyecto, ve a **Settings → Environment Variables** y deja las dos variables solo en **Production**. Así las vistas previas de cada PR no se conectan a tu base real; mostrarán "Falta configurar Supabase en este ambiente", y eso es lo esperado.

## 2. Vercel: agregar el subdominio

1. En el proyecto, ve a **Settings → Domains** y pulsa **Add Existing**.
2. Escribe `sif.alunar.mx` y confirma. Si pregunta el ambiente, es **Production**.
3. Vercel muestra un registro **CNAME** propio de este proyecto, parecido a `d1d4fc829fe7bc7c.vercel-dns-017.com`. Copia el tuyo, no el del ejemplo. Deja esta pestaña abierta.

No elijas la opción de cambiar los servidores DNS (nameservers) a Vercel: movería todo `alunar.mx`, incluido el correo.

## 3. IONOS: agregar el registro DNS

1. Entra a [my.ionos.mx](https://my.ionos.mx) y abre **Dominios y SSL**.
2. En `alunar.mx`, en **Acciones**, pulsa el engrane y elige **DNS**.
3. Revisa si ya hay un registro cuyo nombre de host sea `sif`. Si lo hay, no lo borres sin revisar para qué se usa.
4. Pulsa **Añadir registro** y elige **CNAME**.
5. Llena los campos:
   - **Nombre de host:** `sif` (solo eso, sin `.alunar.mx`)
   - **Apunta a:** el valor que copiaste de Vercel, sin `https://`
   - **TTL:** el que viene
6. Pulsa **Guardar** y confirma con **Sí**.

La ayuda de IONOS describe esto para un subdominio que ya existe. Si el panel no te deja agregarlo, crea primero el subdominio `sif` en la sección de subdominios de `alunar.mx` y repite los pasos desde su propio **DNS**.

El cambio suele verse en menos de una hora, aunque IONOS avisa que puede tardar hasta 48. Cuando Vercel lo detecta, **Settings → Domains** deja de marcar error, y el certificado HTTPS lo pone Vercel.

Si Vercel pide además un registro **TXT** con el nombre `_vercel`, agrégalo igual en IONOS, con el valor que te muestre.

## 4. Supabase: cambiar la dirección del sitio

1. Abre [Authentication → URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration).
2. En **Site URL** cambia `http://localhost:3000` por `https://sif.alunar.mx` y guarda.

**Redirect URLs** se queda vacío: SIF entra con correo y contraseña y no usa enlaces de regreso. En local se puede seguir entrando igual.

## 5. Probar

1. Abre `https://sif.alunar.mx`. Debe mandarte a `/entrar`, con el candado de conexión segura.
2. Entra con tu correo y contraseña. Debes ver "Configura tu perfil financiero" (o "Falta conectar la base de datos" si aún no haces la sección 6).
3. Pulsa **Salir** y vuelve a abrir `https://sif.alunar.mx`: debe pedir de nuevo el inicio de sesión.

## 6. Vercel: conectar la base de datos

Desde el Sprint 1 la aplicación guarda datos y necesita la conexión a la base en el servidor.

1. En el [panel de Supabase](https://supabase.com/dashboard), abre el proyecto, pulsa **Connect** y copia la cadena del **Transaction pooler** (puerto `6543`). No es la misma que usa GitHub Actions, que es la del Session pooler.
2. Cambia `[YOUR-PASSWORD]` por la contraseña de la base. Si tiene símbolos como `@`, `/`, `#` o `%`, escríbelos codificados (`%40`, `%2F`, `%23`, `%25`).
3. En Vercel, en **Settings → Environment Variables**, agrega `DATABASE_URL` con esa cadena, solo en **Production** y marcada como **Sensitive**.
4. Vuelve a publicar desde **Deployments → Redeploy**, o fusiona el siguiente cambio.

Esta cadena da acceso completo a la base: no va en el código, ni en un chat, ni con prefijo `NEXT_PUBLIC_`. Cada consulta corre con la identidad de la persona que inició sesión, así que la seguridad por fila sigue aplicando (ADR 0009).

## Cómo se publica después

- Cada cambio que llega a `main` se publica solo.
- Si trae migraciones, primero se corre **Migrar Supabase** (en **Use workflow from** se elige la rama del PR) y después se fusiona el código que las usa (ADR 0005).
- Cambiar una variable no afecta lo ya publicado: hay que volver a publicar desde **Deployments → Redeploy**.

## Cambiar el nombre

`sif.alunar.mx` es provisional. El código no lo menciona, así que cambiarlo no necesita programar:

1. Repite las secciones 2 a 5 con el nombre nuevo.
2. Cuando funcione, quita `sif.alunar.mx` en Vercel (**Settings → Domains**) y después su CNAME en IONOS. En ese orden y el mismo día: un CNAME que apunta a un servicio que ya no usas es un riesgo.
