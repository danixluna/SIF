# Documentos del dominio

Los documentos de análisis de SIF viven en Dropbox, en `/SIF/Docs`; las auditorías y sus validaciones, en `/SIF/Docs/auditoria`. **No se copian a este repositorio**, que es público. Nunca se borran ni se sobrescriben: cada cambio es una versión nueva en un archivo nuevo.

## Versiones vigentes (19-dic-2026)

Tabla 1.1 del Plan de Desarrollo v0.8.

| Documento | Versión vigente |
|---|---|
| Modelo de dominio | `Domain_v0.22.md` |
| Modelo relacional | `ModeloRelacional_v0.14.md` |
| Historias de usuario | `SIF_Historias_Usuario_MVP_v0.11.md` (112 HU, 12 épicas) |
| Épicas | `SIF_Epicas_MVP_v0.8.md` |
| Escenarios de prueba | `SIF_Escenarios_Prueba_v0.8.md` (CP-01 a CP-87, PM-01 a PM-08) |
| Matriz de trazabilidad | `SIF_Matriz_Trazabilidad_v0.7.md` |
| Plan de desarrollo | `Plan_Desarrollo_v0.8.md` |
| Auditoría integral pre-desarrollo | `auditoria/Auditoria_SIF_Integral_2026-12-19.md` |

Antes de trabajar, revisa en Dropbox si hay una versión más nueva que las de esta tabla.

## Cómo se tradujo el Modelo v0.14 a SQL

`db/migrations` sigue `ModeloRelacional_v0.14.md` tabla por tabla. Convenciones en `docs/adr/0002-orm-drizzle.md` (nombres) y `docs/adr/0006-rls-aislamiento-perfil.md` (aislamiento).

### Puntos por confirmar con el dueño del producto

Decisiones que el modelo no fija y que el esquema resolvió de una forma razonable; se pueden cambiar con una migración nueva.

1. **Reversión de una transferencia entre monedas.** El Domain dice que se devuelve con origen y destino invertidos, y el Modelo suma el `MontoReal` de las reversiones contra el `MontoReal` de la original. En una transferencia invertida, el `MontoReal` va en otra moneda. El esquema cuenta cada reversión por moneda: lo que está en la moneda del origen de la original cuenta contra `MontoReal` y lo demás contra `MontoDestino` (`sif.importe_revertido`). Así CP-86 fila p da el resultado esperado.
2. **Catálogos sin valores en el Domain:** `MetodoPago` (Servicio y Nómina), `Liquidez` y `NivelRiesgo` (Inversión) y `Prioridad` de Concepto Presupuestal quedan como texto libre hasta definir sus valores.
3. **Estado de una deuda:** `Producto.Estado` usa `Activo` para "Activa" y `Liquidada`; una deuda no puede quedar `Inactivo` (P-09).
4. **Tipo de deuda:** se guarda la hoja (`TarjetaCredito`, `Familiar`, `MSI`…); el grupo (Crédito, Préstamo personal…) se obtiene con `sif.grupo_tipo_deuda`.
5. **Reglas que dependen de una categoría base** (gasto desde una inversión solo con Comisiones; ingreso hacia una deuda solo con Reembolsos o Contracargos) identifican la categoría por `clave_base`, una columna que el modelo no tiene y que no cambia al renombrarla (migración 0011, 1-ene-2027). Así se cumple EP-1 HU-10 sin romper P0-04. Alternativa: no dejar renombrar esas tres.
6. **Servicio Compartido:** el modelo pide miembro predeterminado si el ámbito es Individual; el esquema además lo deja vacío si es Compartido.
7. **Bitácora de borrados:** el enum `Accion` no tiene "Baja"; un borrado (reemplazo de titulares, regeneración de snapshot) se registra como `Cambio` con el valor nuevo vacío.
8. **Una transferencia solo se revierte con la transferencia invertida** (0015, `SIFR4`), también entre cuentas de la misma moneda. Un Ajuste toca una sola cuenta: el tope de I-1 la daría por revertida y la otra cuenta quedaría mal. En general, una reversión usa los productos de la original en sentido contrario.

9. **Signo de un Ajuste en una deuda: el código no coincide con los documentos.** RT-02 y el Domain dicen que un Ajuste con la deuda como **destino** sube lo que se debe; `sif.deltas_transaccion` (0009) hace lo contrario, igual que en un pago. Hoy no afecta a nadie, porque aún no se pueden registrar deudas. Propuesta: seguir los documentos, con una migración antes de la primera deuda (Sprint 3). Esa migración también debe adaptar `SIFR4` (0015), que pide que la reversión de un Ajuste invierta los productos.
10. **Meta ligada a una transferencia entre monedas:** el acumulado usa `MontoReal`, en la moneda del origen.
11. **Capital de una inversión en una venta:** se resta `capital × monto ÷ valor` redondeado a 4 decimales; una Transferencia que entra es compra (suma capital) y un Ingreso que entra (rendimiento) no lo cambia.
12. **Nombre de usuario (EP-1 HU-01):** la cuenta se crea en Supabase (ADR 0009), así que el nombre se propone a partir del correo y se confirma al configurar el perfil; después no cambia.
13. **Cambio de Principal (EP-1 HU-06):** quien lo tenía toma el rol que deja la otra persona.
14. **Regla de reparto (EP-12 HU-01):** reemplazado por el punto 40. Reactivar a un miembro pide repartir otra vez, igual que agregarlo.
15. **Reactivar una categoría** no reactiva sus subcategorías; una subcategoría no se reactiva si su padre está inactiva.
16. **Nombres sin repetir (RT-06):** entre lo activo de un perfil, una cuenta no repite nombre con otra cuenta ni un apartado con otro apartado, aunque sean de cuentas distintas; una contraparte no lo repite con otra contraparte. Sin distinguir mayúsculas ni acentos.
17. **Un miembro no es contraparte (EP-2 HU-01):** se rechaza una contraparte de tipo Persona con el nombre de un miembro activo.
18. **Producto inactivo (RT-02, regla 4):** tampoco se puede confirmar una Planeada ni revertir un movimiento suyo hasta reactivarlo. Reactivar una cuenta no reactiva sus apartados ni sus tarjetas.
19. **Cuadrar (EP-3 HU-15):** compara con el saldo al terminar la fecha elegida, así que lo registrado después no cuenta como diferencia. No se acepta una fecha anterior al primer movimiento del producto.
20. **Tasa de rendimiento (EP-3 HU-04):** porcentaje anual; 12.5 significa 12.5 %.
21. **Parte de cada titular:** se redondea a 4 decimales y la diferencia va al Principal, para que las partes sumen siempre el saldo.
22. **Tipo de cambio:** los totales en MXN de EP-3 HU-11 lo necesitan, así que se adelantó de EP-11 HU-08 solo su captura. Sin ninguno, los totales van por moneda.
23. **Catálogo de instituciones (EP-3 HU-10):** lo que agrega un perfil lo ven todos. Solo se agrega (`sif.agregar_institucion`); nadie lo edita desde la app.

24. **Transferencia entre monedas (RT-02, P-01):** se capturan los dos montos y el tipo de cambio es el que resulta, a 6 decimales. Con montos reales, ese redondeo puede mover el resultado más de 0.0001 (333.33 USD por 6,166.61 MXN), así que también se acepta cuando el tipo de cambio es justo el que resulta de los dos montos.
25. **Resto del redondeo (S-2):** va a quien pagó. Si pagó una cuenta mancomunada, al Principal si es titular y, si no, a uno de ellos, siempre el mismo.
26. **Cobro de algo que pagó una cuenta mancomunada (EP-12 HU-04):** el dinero es de sus titulares, según su porcentaje. Un cobro lleva siempre la categoría Reembolsos y no cuenta como ingreso de nadie (P-13g).
27. **Moneda del cobro:** la misma que la del gasto. Si pagan en otra, se registra a una cuenta de la moneda del gasto y luego se transfiere.
28. **Compartido sin regla vigente en la fecha:** ya no pasa (punto 40): el reparto no depende de la fecha.
29. **Filtros de movimientos (EP-10 HU-08):** una cuenta incluye sus apartados, y una categoría, sus subcategorías. Al elegir a una persona se ve su parte; las transferencias y los ajustes, que no son de nadie, aparecen si tocan un producto suyo.
30. **Movimiento anterior al último Ajuste de la cuenta:** se acepta con un aviso, porque ese saldo quizá ya lo incluía.
31. **Condonar (EP-12 HU-06)** pide una nota y solo lo revierte corregir el gasto (punto 36). El monto condonado lo fija la base: lo que falte por cobrar en ese momento.
32. **Fecha de una corrección (EP-10 HU-12):** la reversión lleva la fecha en que se corrige y el movimiento correcto, la suya. Entre las dos, el saldo histórico de la cuenta equivocada sigue mostrando el error.
33. **Ingreso cancelado (EP-10 HU-10):** su reversión es un Gasto con la misma categoría del ingreso, aunque esa categoría no aplique a gastos (0015).
34. **Cobros de un gasto que se corrige (HU-12):** los documentos no lo dicen. Cada cobro se revierte y se registra otra vez, con su cuenta y su fecha, en la cuenta por cobrar del gasto correcto. Se rechaza si esa persona queda debiendo menos de lo que ya pagó.
35. **Cobro de algo condonado:** se puede revertir y corregir. Lo que se deja de cobrar queda pendiente; el monto condonado no cambia (0015).
36. **Gasto corregido con algo condonado:** la cuenta por cobrar nueva nace pendiente, sin condonar.
37. **Ajuste posterior al movimiento que se corrige:** quizá ya compensaba el error. Se avisa y no se toca.
38. **Gasto con una devolución parcial que se corrige:** se revierte lo que queda y el movimiento correcto parte de ese neto.
39. **Reparto de una devolución (A-2):** lo que baja a cada quien suma siempre el monto devuelto y nadie queda en negativo (0015, `SIFR5`).
40. **Reparto predeterminado sin fechas (decisión de Luna, 1-ene-2027; 0016):** cada perfil tiene uno solo y aplica a cualquier fecha. Cada movimiento compartido guarda su reparto al registrarse, así que cambiar el predeterminado solo cuenta para lo que se registre después. Lo ya registrado guardó la regla que tenía. Las reglas anteriores se conservan en la base, sin uso.
41. **Reparto propio de un movimiento (EP-12 HU-02, adelantada del Sprint 6):** por porcentaje o por monto, entre los miembros activos. Al corregir un movimiento se parte del reparto que tenía.
42. **Contraparte solo con el nombre (decisión de Luna, 1-ene-2027; cambia EP-2 HU-06):** agregarla con su tipo es opcional. Si solo se escribe el nombre, se crea como "Otro"; si ya existe, se usa esa, y si estaba inactiva, se reactiva.
43. **Tipo de contraparte "Negocio o comercio" (decisión de Luna, 1-ene-2027; 0016):** para tiendas y puestos informales.

### Documentos de Dropbox por actualizar (puntos 40 a 43)

Aún dicen lo anterior; cada uno necesita una versión nueva: `Domain_v0.22` (Regla de Reparto, Reparto de Transacción, tipos de Contraparte), `ModeloRelacional_v0.14` (`ReglaReparto`, tipo de Contraparte, `vw_TransaccionParteMiembro`), `SIF_Historias_Usuario_MVP_v0.11` (EP-1 HU-04, HU-05 y HU-07, EP-2 HU-01 y HU-06, EP-10 HU-11, EP-12 HU-01 y HU-02), `SIF_Escenarios_Prueba_v0.8` (CP-10, CP-66 y CP-67) y `Plan_Desarrollo_v0.8` (EP-12 HU-02 ya no va en el Sprint 6).

### Qué quedó para después de EP-10 y EP-12 (Sprint 2)

- Revertir y corregir un movimiento (EP-10 HU-10 y HU-12) se adelantaron del Sprint 4. Falta lo que depende de otras épicas: capital de una inversión y signo de un Ajuste en una deuda (Sprint 3), y `CorteAsignado` de una reversión por Ajuste (Sprint 6).
- Filtrar y ligar por servicio, nómina, meta o concepto: con cada épica. Movimientos planeados: con la primera que los genere.

### Qué quedó para después de EP-2 y EP-3

- Tarjetas de crédito y adicionales: la regla ya existe, pero cargan a una deuda, que se da de alta en EP-4 (Sprint 3).
- Recalcular el corte abierto al corregir titulares: cuando existan los cortes (EP-12).

## Qué falta del Sprint 0

Ya están el esquema, `confirmarTransaccion` con el recálculo de saldos (ADR 0008), el inicio de sesión (ADR 0009), las pruebas y la CI. Para usar el inicio de sesión falta crear el proyecto de Supabase (`docs/configurar-supabase.md`). CP-80 está completo: la prueba general (`tests/db/cp80-aislamiento.test.ts`) y las pruebas fila por fila (`tests/db/cp80-filas.test.ts`). Las vistas restantes del modelo llegan con sus sprints.
