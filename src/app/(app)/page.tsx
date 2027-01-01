import { redirect } from "next/navigation";

/** Por ahora, el inicio es el perfil; cambia cuando haya cuentas que mostrar (EP-3). */
export default function Inicio() {
  redirect("/perfil");
}
