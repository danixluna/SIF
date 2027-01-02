# Documentos del dominio

Los documentos de análisis de SIF viven en Dropbox, en `/SIF/Docs`; las auditorías y sus validaciones, en `/SIF/Docs/auditoria`. **No se copian a este repositorio**, que es público. Nunca se borran ni se sobrescriben: cada cambio es una versión nueva en un archivo nuevo.

## Versiones vigentes (2-ene-2027)

Tabla 1.1 del Plan de Desarrollo v0.13. Recogen las decisiones L-1 a L-4 (puntos 40 a 43), T-1 a T-7 (puntos 56 a 68) U-1 a U-9 (puntos 69 a 77) y W-1 a W-9 (puntos 78 a 86).

| Documento | Versión vigente |
|---|---|
| Modelo de dominio | `Domain_v0.27.md` |
| Modelo relacional | `ModeloRelacional_v0.19.md` |
| Historias de usuario | `SIF_Historias_Usuario_MVP_v0.16.md` (115 HU, 12 épicas) |
| Épicas | `SIF_Epicas_MVP_v0.13.md` |
| Escenarios de prueba | `SIF_Escenarios_Prueba_v0.13.md` (CP-01 a CP-114, PM-01 a PM-09) |
| Matriz de trazabilidad | `SIF_Matriz_Trazabilidad_v0.12.md` |
| Plan de desarrollo | `Plan_Desarrollo_v0.13.md` |
| Auditoría integral pre-desarrollo | `auditoria/Auditoria_SIF_Integral_2026-12-19.md` |

Antes de trabajar, revisa en Dropbox si hay una versión más nueva que las de esta tabla.

## Cómo se tradujo el Modelo v0.19 a SQL

`db/migrations` sigue `ModeloRelacional_v0.19.md` tabla por tabla. Convenciones en `docs/adr/0002-orm-drizzle.md` (nombres) y `docs/adr/0006-rls-aislamiento-perfil.md` (aislamiento).

### Puntos por confirmar con el dueño del producto

Decisiones que el modelo no fija y que el esquema resolvió de una forma razonable; se pueden cambiar con una migración nueva.

1. **Reversión de una transferencia entre monedas.** El Domain dice que se devuelve con origen y destino invertidos, y el Modelo suma el `MontoReal` de las reversiones contra el `MontoReal` de la original. En una transferencia invertida, el `MontoReal` va en otra moneda. El esquema cuenta cada reversión por moneda: lo que está en la moneda del origen de la original cuenta contra `MontoReal` y lo demás contra `MontoDestino` (`sif.importe_revertido`). Así CP-86 fila p da el resultado esperado.
2. **Catálogos sin valores en el Domain:** `MetodoPago` (Servicio y Nómina), `Liquidez` y `NivelRiesgo` (Inversión) y `Prioridad` de Concepto Presupuestal quedan como texto libre hasta definir sus valores.
3. **Estado de una deuda:** `Producto.Estado` usa `Activo` para "Activa" y `Liquidada`; `Inactivo` es una deuda archivada (T-3, punto 65).
4. **Tipo de deuda:** se guarda la hoja (`TarjetaCredito`, `Familiar`, `MSI`…); el grupo (Crédito, Préstamo personal…) se obtiene con `sif.grupo_tipo_deuda`.
5. **Reglas que dependen de una categoría base** (gasto desde una inversión solo con Comisiones; ingreso hacia una deuda solo con Cashback, Reembolsos o Contracargos) identifican la categoría por `clave_base`, una columna que el modelo no tiene y que no cambia al renombrarla (migración 0011, 1-ene-2027). Así se cumple EP-1 HU-10 sin romper P0-04. Alternativa: no dejar renombrar esas categorías.
6. **Servicio Compartido:** el modelo pide miembro predeterminado si el ámbito es Individual; el esquema además lo deja vacío si es Compartido.
7. **Bitácora de borrados:** el enum `Accion` no tiene "Baja"; un borrado (reemplazo de titulares, regeneración de snapshot) se registra como `Cambio` con el valor nuevo vacío.
8. **Una transferencia solo se revierte con la transferencia invertida** (0015, `SIFR4`), también entre cuentas de la misma moneda. Un Ajuste toca una sola cuenta: el tope de I-1 la daría por revertida y la otra cuenta quedaría mal. En general, una reversión usa los productos de la original en sentido contrario.

9. **Signo de un Ajuste en una deuda (resuelto en 0017, falta el visto bueno de Luna):** se sigue a RT-02 y al Domain. Un Ajuste con la deuda como **destino** sube lo que se debe y como **origen** lo baja. Hasta 0016 el código hacía lo contrario, pero no había deudas registradas; si las hubiera con ajustes, la migración se detiene. Por lo mismo, un Ajuste que deshace una compra o una devolución de una deuda va del **mismo** lado que ella (`SIFR4`); en todo lo demás, del contrario.
10. **Meta ligada a una transferencia entre monedas:** reemplazado por el punto 78.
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
29. **Filtros de movimientos (EP-10 HU-08):** una cuenta incluye sus apartados, y una categoría, sus subcategorías. Al elegir a una persona se ve su parte; las transferencias y los ajustes, que no son de nadie, aparecen si tocan un producto suyo. Lo corregido y lo deshecho se oculta, y cada movimiento se ve como quedó, salvo que se elija "Mostrar correcciones" (T-7; decisión de Luna, 1-ene-2027). Una devolución de dinero sí se ve.
30. **Movimiento anterior al último Ajuste de la cuenta:** se acepta con un aviso, porque ese saldo quizá ya lo incluía.
31. **Condonar (EP-12 HU-06)** pide una nota y solo lo revierte corregir el gasto (punto 36). El monto condonado lo fija la base: lo que falte por cobrar en ese momento.
32. **Fecha de una corrección (EP-10 HU-12):** la reversión lleva la fecha en que se corrige y el movimiento correcto, la suya. Entre las dos, el saldo histórico de la cuenta equivocada sigue mostrando el error. Para un corte o un cuadre de ese día ya no cuenta (punto 68).
33. **Ingreso cancelado (EP-10 HU-10):** su reversión es un Gasto con la misma categoría del ingreso, aunque esa categoría no aplique a gastos (0015).
34. **Cobros de un gasto que se corrige (HU-12):** los documentos no lo dicen. Cada cobro se revierte y se registra otra vez, con su cuenta y su fecha, en la cuenta por cobrar del gasto correcto. Se rechaza si esa persona queda debiendo menos de lo que ya pagó.
35. **Cobro de algo condonado:** se puede revertir y corregir. Lo que se deja de cobrar queda pendiente; el monto condonado no cambia (0015).
36. **Gasto corregido con algo condonado:** la cuenta por cobrar nueva nace pendiente, sin condonar.
37. **Ajuste posterior al movimiento que se corrige:** quizá ya compensaba el error. Se avisa y no se toca.
38. **Gasto con una devolución parcial que se corrige:** se revierte lo que queda y el movimiento correcto parte de ese neto.
39. **Reparto de una devolución (A-2):** lo que baja a cada quien suma siempre el monto devuelto y nadie queda en negativo (0015, `SIFR5`).
40. **Reparto predeterminado sin fechas (L-1; decisión de Luna, 1-ene-2027; 0016):** cada perfil tiene uno solo y aplica a cualquier fecha. Cada movimiento compartido guarda su reparto al registrarse, así que cambiar el predeterminado solo cuenta para lo que se registre después. Lo ya registrado guardó la regla que tenía. Las reglas anteriores se conservan en la base, sin uso.
41. **Reparto propio de un movimiento (L-2; EP-12 HU-02, adelantada del Sprint 6):** por porcentaje o por monto, entre los miembros activos. Al corregir un movimiento se parte del reparto que tenía.
42. **Contraparte solo con el nombre (L-3; decisión de Luna, 1-ene-2027; cambia EP-2 HU-06):** agregarla con su tipo es opcional. Si solo se escribe el nombre, se crea como "Otro"; si ya existe, se usa esa, y si estaba inactiva, se reactiva.
43. **Tipo de contraparte "Negocio o comercio" (L-4; decisión de Luna, 1-ene-2027; 0016):** para tiendas y puestos informales.

### Qué quedó para después de EP-10 y EP-12 (Sprint 2)

- Revertir y corregir un movimiento (EP-10 HU-10 y HU-12) se adelantaron del Sprint 4. Falta lo que depende de otras épicas: capital de una inversión y signo de un Ajuste en una deuda (Sprint 3), y `CorteAsignado` de una reversión por Ajuste (Sprint 6).
- Filtrar y ligar por nómina: con su épica. Servicio, meta y concepto ya están.

### Sprint 3: deudas, tarjetas de crédito e inversiones (EP-4 y EP-3 HU-08 y HU-09; 0017)

También por confirmar. Donde los documentos no dicen cómo, se eligió esto:

44. **Cuándo se crea un estado de cuenta (EP-4 HU-09):** el mismo día del corte, al abrir la app. Si se registra algo más ese día y sigue Estimado, se recalcula.
45. **Primer estado de cuenta (D8, CP-68):** el del corte que sigue al primer movimiento. Si el saldo inicial se captura con la fecha del último corte, ese estado de cuenta se crea de inmediato; el formulario lo propone.
46. **Avisos (HU-11):** solo dentro de la app, en todas las pantallas, porque no hay correo ni proceso diario. Cada uno se registra una vez; el de 3 días antes sale la primera vez que se abre la app entre ese día y la víspera. El mensaje se ve hasta que se cubre el mínimo o llega el siguiente corte. Solo cuenta el último estado de cuenta de cada tarjeta.
47. **Reaviso (CP-71):** si en el mismo paso se deshace un pago y se registra el correcto, no hay aviso.
48. **Costo del crédito (P1-07):** en una tarjeta de crédito no se muestra, porque no tiene un monto original; en su lugar va la suma de intereses y comisiones registrados. Una disposición posterior (Transferencia que sale de la deuda) cuenta como dinero recibido.
49. **Confirmar otra vez un estado de cuenta (HU-10)** solo cambia lo que dijo el banco.
50. **Movimiento corregido de un periodo ya cerrado:** la reversión lleva la fecha de hoy (punto 32), pero los estados de cuenta quedan sin el error (puntos 68 y 70).
51. **Tarjeta de crédito en ceros:** queda Liquidada (P-04), pero se sigue mostrando entre las activas y su nombre no se puede repetir. Si ya no se usa, se archiva (punto 65).
52. **Categoría base "Intereses"**, subcategoría de Comisiones, con clave `intereses`: de ahí salen los intereses del periodo. A los perfiles que ya tenían una con ese nombre se les conserva.
53. **Capital de una inversión al deshacer una venta (P1-13):** regresa exactamente lo que la venta quitó, que se guarda en `transaccion.capital_retirado`. El capital capturado en "ya la tenía" no se edita después.
54. **Valuar una inversión (EP-3 HU-09):** no se acepta una fecha anterior a la última valuación. Si vale lo mismo, solo avanza la fecha.
55. **Liquidez y riesgo de una inversión (punto 2):** se proponen Inmediata, En unos días, Hasta que venza y Difícil de vender; y Bajo, Medio y Alto. Son opcionales.

### Cashback en una tarjeta de crédito (pedido de Luna, 1-ene-2027; T-6; 0018)

56. **Categoría base "Cashback"**, con clave `cashback`: aplica a Ingreso y puede llegar a una cuenta o a una deuda. En una deuda baja lo que se debe, cuenta como ingreso de la persona elegida y, como todo Ingreso, no cuenta como pago del estado de cuenta (HU-11). A los perfiles que ya tenían una con ese nombre se les conserva.
57. **Rendimientos sigue sin llegar a una deuda:** el rendimiento de una cuenta que no se quiere registrar en SIF se captura como Cashback en la tarjeta, con una nota.
58. **Solo se ofrecen las categorías que el producto acepta**, al registrar, corregir o reclasificar un movimiento.

### Compras a meses, ciclos y archivar (decisiones T-1 a T-7, 1-ene-2027; 0019)

Luna decidió que una compra a meses cuenta completa el día de la compra, que vive en su tarjeta y afecta su límite, que una deuda en ceros se archiva, el ciclo por días, "Ya pagado antes de SIF" y ocultar las correcciones. Lo que no dijo cómo, se resolvió así:

59. **Solo meses sin intereses (T-1).** Una compra con intereses o en parcialidades sigue como deuda aparte (Compra Financiada).
60. **Cuándo toca cada mensualidad (T-1):** la primera, en el primer corte desde la fecha de la compra (ese día incluido); la última lleva la diferencia del redondeo.
61. **Devolución parcial de una compra a meses (T-1):** abona a la tarjeta y las mensualidades siguen igual. Si se devuelve todo, se quitan.
62. **Una ya empezada (T-1)** nunca es un gasto. Si lo que falta no estaba en el saldo, entra con un Ajuste; ese Ajuste no se corrige, se deshace y se registra otra vez.
63. **Mínimo con mensualidades (T-1, PM-09):** la regla de Banco de México sobre lo que no está a meses, más las mensualidades del corte, sin pasar del saldo menos lo que aún no vence. Eso último es también el pago estimado para no generar intereses; no cambia la situación "Sin intereses", que pide el dato del banco.
64. **Ciclo por días (T-2):** de 7 a 60 días, con 1 a 60 para pagar, desde la fecha de un corte conocido, pasado o futuro. Al cambiar el ciclo, las mensualidades que faltan pasan a los cortes nuevos; los estados de cuenta ya creados, según el punto 71.
65. **Archivar (T-3)** pide saldo 0, también sin saldo a favor. Al recuperarla queda Liquidada. Su nombre queda libre mientras está archivada.
66. **Deuda liquidada al registrar (T-3):** no se ofrece. Sí una tarjeta en ceros, una deuda con saldo a favor y la del movimiento que se corrige.
67. **Pagado antes de SIF (T-4):** si se deja vacío al crear, es lo recibido menos lo que se debe, si es mayor que 0. Las deudas que ya existían quedan en 0 y se pueden editar.
68. **Qué es un error (T-5):** lo que se revirtió con un Ajuste o lo que tiene un movimiento correcto en su lugar. En un estado de cuenta cuenta en la fecha del error (punto 70). Cuadrar con una fecha pasada usa la misma regla.

### Sprint 4: servicios y movimientos planeados (EP-5 y EP-10; decisiones U-1 a U-7, 2-ene-2027; 0020 y 0021)

Luna pidió los signos de la lista y que el estado de cuenta se recalcule al cambiar la fecha de corte o con ajustes y correcciones. Lo que no dijo cómo, se resolvió así y queda por confirmar:

69. **Signos en la lista (U-1; pedido de Luna):** un gasto en negativo, un ingreso en positivo y una transferencia sin signo. Un ajuste lleva − si deja al hogar con menos: baja una cuenta o sube una deuda. Es solo la forma de mostrarlo; los saldos no cambian.
70. **Recalcular un estado de cuenta Confirmado (U-2; pedido de Luna):** cambian las cifras que calcula SIF (saldo al corte, intereses, sugeridos). El mínimo, el pago sin intereses y el saldo que se copiaron del banco nunca cambian.
71. **Cambiar las fechas de corte (U-3):** la app pregunta por qué. Si estaban mal, los estados de cuenta se rehacen con las fechas correctas; si las cambió el banco, valen desde el siguiente corte.
72. **Movimientos planeados (U-4):** no tocan saldos y al confirmarlos se conserva lo esperado. Se ven en "Por venir". Uno anulado queda a la vista; borrar es solo para lo anotado por error. Un ajuste no se planea.
73. **Servicio (U-5):** además de lo que pide EP-5 HU-01, guarda con qué se paga y la categoría de sus gastos, las dos opcionales. El método de pago es "Lo pago yo cada vez" o "Se cobra solo". Entre los activos no se repite el nombre, y lo cuida la base.
74. **Próximo pago de un servicio (U-6):** el que sigue al último anotado. Si la primera fecha es vieja, no se proponen los pagos de antes de hoy. Un gasto del servicio puede ser un cargo extra, que no cuenta como uno de sus pagos.
75. **Etiquetas y archivos (U-7):** hasta 10 de cada uno por movimiento. Al corregirlo pasan al movimiento correcto.
76. **Moneda de un servicio (U-8; pedido de Luna, cambia U-5; 0022):** es la que cobra el proveedor, sin importar con qué se pague. Si la cuenta es de otra moneda, en cada pago se captura lo que salió y la pantalla dice el tipo de cambio que resulta, que no se guarda. Un pago planeado de esa cuenta es un estimado con el último tipo de cambio capturado, y al confirmarlo se pide lo que salió. Los servicios que ya existían conservan su cifra en la moneda de su cuenta: se corrigen al editarlos.
77. **Último pago de un servicio (U-9; pedido de Luna; 0023):** al crearlo se puede dar la fecha del último pago en vez de la del próximo; el siguiente se cuenta desde ahí, sin proponer otra vez el que ya se hizo. SIF busca gastos sin servicio a una semana o menos de esa fecha y ofrece enlazar uno; es opcional y no crea ni cambia montos ni saldos. El gasto enlazado hereda la necesidad del servicio. También se puede al editar un servicio que aún no tiene pagos.

### Sprint 5: metas y presupuesto (EP-8 y EP-9; decisiones W-1 a W-9, 2-ene-2027; 0024)

Las eligió Claude donde los documentos no dicen cómo; quedan por confirmar:

78. **Moneda de una meta (W-1):** es la de su destino; sin destino, pesos. El acumulado suma lo que llegó al destino o salió de él, en esa moneda. No cambia cuando la meta ya tiene movimientos.
79. **Cuentas y fechas de lo planeado (W-2):** una aportación programada guarda de qué cuenta sale. Un concepto guarda de dónde sale (o a dónde llega), a dónde va si es ahorro, y su primera fecha; "solo este mes" evita que se copie al siguiente. Las cuentas son opcionales, pero hacen falta para generar sus planeadas.
80. **Lo esperado de un concepto (W-3):** el monto es el de cada vez, en pesos; lo esperado del mes es ese monto por las veces que toca. Los dólares se suman al tipo de cambio de su día o al más cercano; sin ninguno, SIF avisa cuáles faltan. Un concepto de servicio toma sus fechas del servicio.
81. **Cerrar el mes (W-4):** solo cuando ya terminó. Cada planeada pendiente se anula o se pasa al mes siguiente, a su mismo concepto o a uno que no se repite; si ese mes no tiene presupuesto, se crea copiando el que se cierra. La planeada conserva su ocurrencia y el mes que la recibe espera también su monto. Un movimiento no se liga a un concepto de un mes cerrado ni se quita de él.
82. **Disponible (W-5):** ingresos − gastos − pagos de deudas − ahorro, planeado y real. Liquidación es lo que se debe hoy más lo ya pagado en el mes, así que pagarla no cambia el plan. Si las compras con una tarjeta ya están planeadas como gastos, su pago se cuenta otra vez; SIF lo advierte y no lo descuenta.
83. **Dónde cuenta un movimiento sin concepto (W-6):** un gasto o un ingreso cuenta solo en el concepto de su categoría: antes el de su subcategoría que el de la categoría, y antes el de su miembro que el del hogar. Si hay empate no cuenta en ninguno y se ve aparte, hasta que la persona elige. Nunca cuenta en dos.
84. **Estados de una meta (W-7):** planeada pasa a Activa o Cancelada; Activa, a Pausada, Cumplida o Cancelada; Pausada, a Activa, Cumplida o Cancelada; Cumplida y Cancelada, a Activa. Solo se marca Cumplida si ya llegó al objetivo. Fuera de Activa, su concepto deja de contar en los presupuestos abiertos, desde el mes en curso.
85. **Servicios en el presupuesto (W-8):** los servicios activos que toca pagar en el mes y no están en el plan se agregan todos con un botón.
86. **Generar planeadas (W-9):** se generan todas las del presupuesto o las de un concepto. Las fechas que ya pasaron no se anotan: SIF dice cuántas son. También dice a qué conceptos les falta la cuenta.

Límite conocido: lo que se pasa de un servicio al mes siguiente se ve en lo planeado de ese mes, pero no aumenta lo que espera su renglón.

### Qué quedó para después de EP-2, EP-3 y EP-4

- Recalcular el corte abierto al corregir titulares: cuando existan los cortes (EP-12).

## Qué falta del Sprint 0

Ya están el esquema, `confirmarTransaccion` con el recálculo de saldos (ADR 0008), el inicio de sesión (ADR 0009), las pruebas y la CI. Para usar el inicio de sesión falta crear el proyecto de Supabase (`docs/configurar-supabase.md`). CP-80 está completo: la prueba general (`tests/db/cp80-aislamiento.test.ts`) y las pruebas fila por fila (`tests/db/cp80-filas.test.ts`). Las vistas restantes del modelo llegan con sus sprints.
