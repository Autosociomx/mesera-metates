# Mesera Metates — app de la mesera (Fase 1)

- **PARA QUIÉN ES:** Miguel (revisión) y, ya configurada, las meseras de Taquería Los Metates en su propio celular.
- **QUIÉN LO ENTREGA:** autosocio, 12 de diciembre de 2026.
- **QUÉ SIGUE:** terminar la conexión en vivo (pasos al final) y hacer la primera prueba de comanda.
- **ESTADO:** código completo y verificado (sintaxis y manifiesto). **Todavía no opera en vivo:** falta que el SQL termine de correr en Supabase y pegar la anon key en `config.js`.

App estática (HTML/CSS/JS sin build) pensada para el repo GitHub Pages **`mesera-metates`** → `autosociomx.github.io/mesera-metates`. Instalable en la pantalla principal del celular (PWA: nombre «Mesera Metates», ícono propio, service worker básico que guarda solo la cáscara de la app, nunca datos de Supabase).

## Qué hace (Fase 1)

- **Login con usuario y contraseña** (Supabase Auth): cada mesera entra con SU usuario y contraseña, **sin correo visible**. Se acabó la clave de 4 dígitos. La app arma sola el identificador interno que Supabase pide: lo que ella escribe, en minúsculas y sin espacios, con `@metates.app` agregado si no trae `@` (ej. `maria` → `maria@metates.app`); si escribe el identificador completo con @, también entra. Las cuentas las crea la dueña en Supabase con ese identificador interno (`<usuario>@metates.app`).
- **Roles en la base, no en la pantalla:** lee su fila de `mt_perfiles`. Si la cuenta no está registrada, está desactivada o es de dueña, la app no la deja pasar (la dueña tiene su propio despliegue: el panel).
- **Sesión de turno propia:** si la dueña ya abrió el turno, la mesera inicia (o reanuda) SU sesión con un toque; queda registrada su entrada y su equipo (Burrero 1 o 2, según su perfil). Al terminar, registra su salida. Sin turno abierto, la app le dice que espere a que la dueña lo abra.
- **Comanda con el menú canónico de la base:** categorías fijas y productos grandes y táctiles, leídos de `mt_menu_categorias` / `mt_menu_productos`. Nada de precios escritos en el código.
- **Gramática de opciones tal como vive en la base:** tortilla y carne en tacos, queso en vampiros, base en burros, salsas, quitar acompañamientos, sabor escrito para las aguas. Una opción con un solo valor posible ya viene fijada por el producto y **no se vuelve a preguntar** (igual que la receta fija del San Blas: lo que no trae la gramática, no se pregunta).
- **«¿Para quién es?» por platillo**, nota por platillo y nota de la mesa, cantidad por partida, mesa 1–8.
- **Un solo botón verde para enviar.** La comanda se guarda en `mt_comandas` y sus partidas en `mt_comanda_items`, cada una con su **estación ya resuelta** (la del producto; los burros van al burrero de SU equipo; si esa estación está apagada hoy, se desvía a su gemela según `mt_estaciones`). El folio lo asigna la base.
- **Su flujo y su historial, nada más:** «Mis comandas» lee la vista **`mt_v_mesera_comandas`**, que ni siquiera transporta totales ni datos de clientes web. En su pantalla **no hay precios ni totales en ninguna parte** — el precio de cada partida se calcula en silencio desde la gramática porque la base lo necesita para la cuenta de la dueña, pero jamás se muestra aquí. El estado de sus comandas (recibida, en cocina, lista…) se actualiza en vivo (Realtime) o con el botón Actualizar.

## Qué NO hace todavía

- **No imprime nada.** La impresión real (la cuenta en la impresora de Caja desde la computadora central) es el paso siguiente y vive en el panel de la dueña, que es quien tiene las impresoras.
- **No es el panel de la dueña.** Cortes, ventas, reportes, configuración y confirmar pedidos web van en `panel-metates`, un despliegue separado (siguiente pieza).
- **No recibe pedidos de la página pública** ni cobra: el pago CoDi y el flujo web→panel son fases posteriores (el esquema ya trae los campos).
- **No funciona sin internet** para operar (el service worker solo acelera la apertura; las comandas siempre van a la base en vivo). El HTML local de Fase 1 sigue siendo el respaldo sin internet.
- La gramática completa de burros (salsas/aderezo que no cambian precio) se importa del JSON del HTML de Fase 1 al conectar, como marca `DESPLIEGUE.md` — la app ya la sabe leer en cuanto esté en la base.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Pantallas: login, avisos, iniciar turno, comanda, mis comandas, hoja de opciones |
| `styles.css` | Diseño tipo app de comida: botones grandes, categorías fijas, un botón verde |
| `app.js` | Toda la lógica (auth, turno/sesión, menú, gramática, envío, historial, realtime) |
| `config.js` | URL de Supabase (puesta) y la **anon key por pegar** |
| `manifest.webmanifest` + `icons/` | PWA «Mesera Metates» (ícono generado por código: círculo negro, anillo rojo, M amarilla) |
| `sw.js` | Service worker básico de la cáscara |

## Qué falta para probarla en vivo (en este orden)

1. **Que el SQL termine de ejecutarse en Supabase** — proyecto ConectaX (`gizfikiwsjylemdrpvkx`), SQL Editor, correr `../schema.sql`. Verificación: `select count(*) from public.mt_menu_productos;` debe dar **28**.
2. **Pegar la anon key en `config.js`** — de dónde sale: supabase.com → proyecto ConectaX → **Settings → API** → «anon public». Es pública por diseño; la seguridad la pone RLS. La `service_role` jamás va en esta app.
3. **Crear la cuenta de la primera mesera** — la crea la dueña en Supabase → Authentication → Users → Add user, con el identificador interno de la mesera (`<usuario>@metates.app`, ej. `maria@metates.app`) y su contraseña; copiar su UUID y registrar su perfil:
   ```sql
   insert into public.mt_perfiles(id, rol, nombre, equipo)
   values ('<UUID>', 'mesera', '<su nombre>', 'burrero1');  -- o 'burrero2'
   ```
   (Y la cuenta de la dueña con `rol='duena'`, para que ella pueda abrir el turno desde su panel.)
4. **Subir la app** al repo `mesera-metates` (GitHub Pages, rama `main`, raíz) y abrirla en el celular de la mesera; instalarla en pantalla principal.

## Orden de la primera prueba

1. La **dueña abre el turno** (desde su panel; mientras el panel no exista, se puede abrir con una fila en `mt_turnos` desde el SQL Editor).
2. La mesera entra con SU usuario en SU celular e **inicia su sesión de turno**.
3. Levanta una **comanda de prueba**: un taco de maíz asada, uno de harina mixto, un vampiro con queso y un burro de su equipo, con un «¿para quién es?» de prueba.
4. Toca **Enviar comanda** → la app muestra el folio que asignó la base.
5. **Verificarla en la base** (SQL Editor):
   ```sql
   select folio, origen, mesa, estado, creada_en from public.mt_comandas order by creada_en desc limit 1;
   select nombre, qty, precio_unit, importe, estacion_destino, para_quien
     from public.mt_comanda_items where comanda_id = '<id de la comanda>';
   ```
   Las partidas deben traer la estación correcta (tortillera para tacos/vampiro, su burrero para el burro) y los precios de la gramática (32, 50, 65…).
6. **Prueba de rol:** con la cuenta de la mesera, confirmar que en «Mis comandas» solo salen las suyas y que no aparece ningún total.
7. De ahí sigue el paso ya planeado: **la impresión de la cuenta en Caja** desde la computadora central (cuando el panel esté conectado, esa comanda de prueba es la primera que se imprime).
