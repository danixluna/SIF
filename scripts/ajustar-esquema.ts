/**
 * Paso posterior a `drizzle-kit pull` (npm run db:pull):
 * - borra la migración SQL y la carpeta meta que genera drizzle-kit (las migraciones son las de db/migrations);
 * - borra relations.ts: con las FK compuestas sale incompleto; las relaciones se declaran en cada módulo cuando hagan falta;
 * - quita de cada tabla el bloque de llaves, índices, checks y políticas: drizzle-kit los lee mal con las FK
 *   compuestas (invierte columnas y corta expresiones) y crean ciclos de tipos. La fuente de verdad de las
 *   restricciones es db/migrations; el esquema de Drizzle solo da columnas y tipos para las consultas;
 * - quita la consulta de cada vista (queda como .existing()): su fuente es db/migrations, y cada versión de PostgreSQL
 *   la escribe distinto;
 * - ordena enums, tablas y vistas por nombre: drizzle-kit los entrega en distinto orden según el servidor,
 *   y la CI compara este archivo con el que genera;
 * - importa auth.users de Supabase, que drizzle-kit referencia pero no define (FK usuario.id → auth.users.id).
 */
import { readFile, rm, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

const carpeta = path.resolve(import.meta.dirname, "..", "src", "db", "generado");

for (const f of await readdir(carpeta)) {
  if (f.endsWith(".sql") || f === "meta" || f === "relations.ts") await rm(path.join(carpeta, f), { recursive: true, force: true });
}

const archivo = path.join(carpeta, "schema.ts");
let esquema = await readFile(archivo, "utf8");
const importacion = 'import { authUsers as users } from "drizzle-orm/supabase";\n';
if (/\busers\./.test(esquema) && !esquema.includes(importacion)) {
  esquema = esquema.replace(/(import \{ sql \} from "drizzle-orm"\n)/, `$1${importacion}`);
}
// Quita el segundo argumento de pgTable(...): ", (table) => [ ... ]".
function quitarExtras(texto: string): string {
  const marca = "}, (table) => [";
  let salida = "";
  let i = 0;
  for (;;) {
    const j = texto.indexOf(marca, i);
    if (j < 0) return salida + texto.slice(i);
    salida += texto.slice(i, j + 1);
    let k = j + marca.length;
    let profundidad = 1;
    let enCadena: string | null = null;
    while (profundidad > 0) {
      const c = texto[k];
      if (enCadena) {
        if (c === "\\") k++;
        else if (c === enCadena) enCadena = null;
      } else if (c === '"' || c === "'" || c === "`") enCadena = c;
      else if (c === "[") profundidad++;
      else if (c === "]") profundidad--;
      k++;
    }
    i = k;
  }
}
esquema = quitarExtras(esquema);
esquema = esquema.replace(/^\}\)(?:\.with\([^)]*\))?\.as\(sql`[^`]*`\);$/gm, "}).existing();");
esquema = ordenar(esquema);
if (!/\busers\./.test(esquema)) esquema = esquema.replace(importacion, "");
// La lista de importaciones de pg-core también sale en distinto orden: se rehace con lo que se usa, ordenado.
esquema = esquema.replace(/^import \{([^}]*)\} from "drizzle-orm\/pg-core"\n/m, (_linea, nombres: string) => {
  const cuerpo = esquema.replace(/^import .*\n/gm, "");
  const usados = nombres
    .split(",")
    .map((n) => n.trim().replace(/^type /, ""))
    .filter((n) => n && new RegExp(`\\b${n}\\(`).test(cuerpo))
    .sort();
  return `import { ${usados.join(", ")} } from "drizzle-orm/pg-core";\n`;
});

// Ordena por nombre los enums, las tablas y las vistas; deja igual las importaciones.
function ordenar(texto: string): string {
  const patrones = [/^export const \w+ = pgEnum\("([^"]+)".*\n/gm, /^export const \w+ = pgTable\("([^"]+)", \{[\s\S]*?\n\}\);\n/gm];
  let resto = texto;
  const bloques: string[] = [];
  for (const patron of patrones) {
    const encontrados = [...resto.matchAll(patron)].map((m) => ({ nombre: m[1]!, texto: m[0] }));
    for (const b of encontrados) resto = resto.replace(b.texto, "");
    encontrados.sort((a, b) => a.nombre.localeCompare(b.nombre));
    bloques.push(encontrados.map((b) => b.texto).join(patron.source.includes("pgTable") ? "\n" : ""));
  }
  const [cabecera, ...cola] = resto.split(/\n(?=export const \w+ = pgView)/);
  return [cabecera!.trimEnd(), "", bloques[0]!.trimEnd(), "", bloques[1]!.trimEnd(), ...cola.map((v) => "\n" + v.trim()).sort()].join("\n") + "\n";
}

const aviso = "// Generado con `npm run db:pull` a partir de db/migrations. No se edita a mano.\n";
if (!esquema.startsWith(aviso)) esquema = aviso + esquema;
await writeFile(archivo, esquema);
console.log("esquema de Drizzle ajustado");
