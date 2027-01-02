import { notFound, redirect } from "next/navigation";
import { enlaceParaVer } from "@/lib/almacen";
import { conPerfil } from "@/lib/sesion";
import { rutaDe } from "@/modules/adjuntos/adjuntos";

/** HU-13: abre un archivo con un enlace que dura un minuto (ADR 0003). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; adjunto: string }> }) {
  const { adjunto } = await params;
  const archivo = await conPerfil((db, p) => rutaDe(db, p.id, adjunto));
  if (!archivo) notFound();
  redirect(await enlaceParaVer(archivo.ruta));
}
