import { redirect } from "next/navigation";

/** El inicio son las cuentas (EP-3 HU-11) hasta que exista el panel (EP-11). */
export default function Inicio() {
  redirect("/cuentas");
}
