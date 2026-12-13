'use strict';
/* ════════════════════════════════════════════════════════════════════
   Mesera Metates — Fase 1
   La mesera entra con SU cuenta, abre SU sesión de turno, levanta la
   comanda con el menú canónico de la base y la envía. En su pantalla
   NO hay precios ni totales: el dinero no existe para su rol (la base
   lo garantiza con RLS y la vista mt_v_mesera_comandas, sin montos).
   ════════════════════════════════════════════════════════════════════ */

const $ = (id) => document.getElementById(id);
const PANTALLAS = ['pantalla-config', 'pantalla-login', 'pantalla-aviso', 'pantalla-turno', 'pantalla-app'];

function mostrar(id) {
  PANTALLAS.forEach((p) => $(p).classList.toggle('oculta', p !== id));
  window.scrollTo(0, 0);
}
function aviso(titulo, texto, reintentar) {
  $('aviso-titulo').textContent = titulo;
  $('aviso-texto').textContent = texto;
  $('btn-aviso-reintentar').classList.toggle('oculta', !reintentar);
  mostrar('pantalla-aviso');
}
function errorHumano(err) {
  if (!err) return 'Algo salió mal. Intenta de nuevo.';
  const m = (err.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'Usuario o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Tu usuario aún no está confirmado. Avisa a la dueña.';
  if (m.includes('network') || m.includes('fetch')) return 'Sin conexión. Revisa el internet del celular.';
  return err.message || 'Algo salió mal. Intenta de nuevo.';
}

/* ── Configuración y cliente ─────────────────────────────── */
const cfg = window.MT_CONFIG || {};
const FALTA_KEY = !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY === 'PEGA_AQUI_LA_ANON_KEY';
let sb = null;
if (!FALTA_KEY && window.supabase) {
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
}

/* ── Estado ──────────────────────────────────────────────── */
const E = {
  user: null,
  perfil: null,        // fila de mt_perfiles (rol mesera)
  turno: null,         // turno abierto (mt_turnos)
  sesion: null,        // su sesión (mt_sesiones) del turno abierto
  categorias: [],
  productos: [],
  estaciones: {},      // id -> fila mt_estaciones
  catSel: null,
  mesa: null,
  carrito: [],         // {producto, qty, elecciones, para_quien, nota}
  hoja: null,          // {producto, sel{}, qty}
  canal: null,
};

/* ── Arranque ────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  registrarSW();
  prepararInstalacion();
  if (FALTA_KEY || !sb) { mostrar('pantalla-config'); return; }
  cablearBotones();
  const { data } = await sb.auth.getSession();
  if (data.session) { E.user = data.session.user; await entrar(); }
  else mostrar('pantalla-login');
  sb.auth.onAuthStateChange(async (_ev, session) => {
    if (!session) { E.user = null; mostrar('pantalla-login'); }
  });
});

function cablearBotones() {
  $('form-login').addEventListener('submit', login);
  $('btn-aviso-salir').addEventListener('click', salir);
  $('btn-turno-salir').addEventListener('click', salir);
  $('btn-salir').addEventListener('click', salir);
  $('btn-aviso-reintentar').addEventListener('click', () => entrar());
  $('btn-iniciar-turno').addEventListener('click', iniciarTurno);
  $('tab-comanda').addEventListener('click', () => cambiarVista('comanda'));
  $('tab-historial').addEventListener('click', () => cambiarVista('historial'));
  $('btn-refrescar').addEventListener('click', cargarHistorial);
  $('btn-cerrar-sesion-turno').addEventListener('click', cerrarSesionTurno);
  $('btn-enviar').addEventListener('click', enviarComanda);
  $('hoja-cerrar').addEventListener('click', cerrarHoja);
  $('hoja-fondo').addEventListener('click', cerrarHoja);
  $('hoja-agregar').addEventListener('click', agregarDeHoja);
  $('qty-mas').addEventListener('click', () => hojaQty(1));
  $('qty-menos').addEventListener('click', () => hojaQty(-1));
  $('ok-cerrar').addEventListener('click', () => $('modal-ok').classList.add('oculta'));
}

/* ── Login / salida ──────────────────────────────────────── */
/* La pantalla pide solo el USUARIO, sin correo visible. La app arma
   sola el identificador interno de Supabase Auth: minúsculas, sin
   espacios, y si no trae «@» le agrega «@metates.app». Si la persona
   escribe el identificador completo con @, se usa tal cual. */
function identificadorInterno(valor) {
  const limpio = String(valor || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!limpio) return '';
  return limpio.includes('@') ? limpio : limpio + '@metates.app';
}
async function login(ev) {
  ev.preventDefault();
  const btn = $('btn-login');
  const err = $('login-error');
  err.classList.add('oculta');
  btn.disabled = true; btn.textContent = 'Entrando…';
  const { data, error } = await sb.auth.signInWithPassword({
    email: identificadorInterno($('login-usuario').value),
    password: $('login-clave').value,
  });
  btn.disabled = false; btn.textContent = 'Entrar';
  if (error) { err.textContent = errorHumano(error); err.classList.remove('oculta'); return; }
  E.user = data.user;
  await entrar();
}
async function salir() {
  if (E.canal) { try { await sb.removeChannel(E.canal); } catch (_) {} E.canal = null; }
  await sb.auth.signOut();
  E.user = null; E.perfil = null; E.sesion = null; E.carrito = [];
  mostrar('pantalla-login');
}

/* ── Entrada: perfil → turno → sesión → app ──────────────── */
async function entrar() {
  // 1) Su perfil y su rol
  const { data: perfil, error: e1 } = await sb
    .from('mt_perfiles').select('id, rol, nombre, equipo, activa')
    .eq('id', E.user.id).single();
  if (e1 || !perfil) {
    aviso('Cuenta sin registro',
      'Tu cuenta existe, pero todavía no está registrada en el sistema de Metates. Avisa a la dueña para que te dé de alta.',
      false);
    return;
  }
  if (!perfil.activa) {
    aviso('Cuenta desactivada', 'Tu cuenta está desactivada. Habla con la dueña.', false);
    return;
  }
  if (perfil.rol !== 'duena' && perfil.rol !== 'mesera') {
    aviso('Rol no reconocido', 'Tu cuenta no tiene un rol válido. Avisa a la dueña.', false);
    return;
  }
  if (perfil.rol === 'duena') {
    aviso('Esta es la app de la mesera',
      'Tu cuenta es de dueña: tu pantalla es el panel (panel-metates), no esta app. Aquí solo entran las meseras con su cuenta.',
      false);
    return;
  }
  E.perfil = perfil;

  // 2) ¿Hay turno abierto? (lo abre la dueña desde su panel)
  const { data: turnos, error: e2 } = await sb
    .from('mt_turnos').select('id, fecha, estado')
    .eq('estado', 'abierto').order('apertura', { ascending: false }).limit(1);
  if (e2) { aviso('No se pudo revisar el turno', errorHumano(e2), true); return; }
  if (!turnos || !turnos.length) {
    aviso('Todavía no hay turno abierto',
      'La dueña abre el turno desde su panel. Cuando lo abra, vuelve a revisar y podrás iniciar tu sesión.',
      true);
    return;
  }
  E.turno = turnos[0];

  // 3) Su sesión en ese turno
  const { data: sesiones } = await sb
    .from('mt_sesiones').select('id, turno_id, mesera_id, estacion, entrada, salida')
    .eq('turno_id', E.turno.id).eq('mesera_id', E.user.id).limit(1);
  E.sesion = sesiones && sesiones.length ? sesiones[0] : null;

  if (!E.sesion || E.sesion.salida) {
    $('turno-nombre').textContent = perfil.nombre;
    $('turno-equipo').textContent =
      (perfil.equipo === 'burrero2' ? 'Burrero 2' : 'Burrero 1');
    $('btn-iniciar-turno').textContent = E.sesion ? 'Reanudar mi turno' : 'Iniciar mi turno';
    $('turno-error').classList.add('oculta');
    mostrar('pantalla-turno');
    return;
  }
  await abrirApp();
}

async function iniciarTurno() {
  const btn = $('btn-iniciar-turno');
  const err = $('turno-error');
  err.classList.add('oculta');
  btn.disabled = true; btn.textContent = 'Un momento…';
  let res;
  if (E.sesion && E.sesion.salida) {
    // Reanudar: la misma fila (hay una sola sesión por mesera y turno)
    res = await sb.from('mt_sesiones')
      .update({ salida: null }).eq('id', E.sesion.id)
      .select('id, turno_id, mesera_id, estacion, entrada, salida').single();
  } else {
    res = await sb.from('mt_sesiones')
      .insert({
        turno_id: E.turno.id,
        mesera_id: E.user.id,
        estacion: E.perfil.equipo === 'burrero2' ? 'burrero2' : 'burrero1',
      })
      .select('id, turno_id, mesera_id, estacion, entrada, salida').single();
  }
  btn.disabled = false;
  if (res.error) {
    err.textContent = errorHumano(res.error);
    err.classList.remove('oculta');
    btn.textContent = E.sesion ? 'Reanudar mi turno' : 'Iniciar mi turno';
    return;
  }
  E.sesion = res.data;
  await abrirApp();
}

async function cerrarSesionTurno() {
  if (!E.sesion) return;
  if (E.carrito.length &&
      !confirm('Tienes una comanda sin enviar. Si terminas tu turno, se pierde. ¿Seguir?')) return;
  const { error } = await sb.from('mt_sesiones')
    .update({ salida: new Date().toISOString() }).eq('id', E.sesion.id);
  if (error) { alert(errorHumano(error)); return; }
  E.sesion.salida = new Date().toISOString();
  E.carrito = [];
  await entrar();
}

/* ── Abrir la app: menú canónico + estaciones ────────────── */
async function abrirApp() {
  $('barra-nombre').textContent = E.perfil.nombre;
  $('barra-detalle').textContent =
    'Equipo: ' + (E.sesion.estacion === 'burrero2' ? 'Burrero 2' : 'Burrero 1');
  mostrar('pantalla-app');
  construirMesas();
  const ok = await cargarMenu();
  if (ok) { await cargarHistorial(); suscribirRealtime(); }
}

async function cargarMenu() {
  const [{ data: cats, error: e1 }, { data: prods, error: e2 }, { data: ests }] =
    await Promise.all([
      sb.from('mt_menu_categorias').select('id, nombre, orden').order('orden'),
      sb.from('mt_menu_productos')
        .select('id, categoria_id, nombre, descripcion, precio_base, gramatica, estacion_destino, orden')
        .eq('activo', true).order('orden'),
      sb.from('mt_estaciones').select('id, nombre, activa, desvio_a'),
    ]);
  if (e1 || e2) {
    $('productos').innerHTML =
      '<p class="error">No se pudo cargar el menú. Revisa la conexión y vuelve a entrar.</p>';
    return false;
  }
  E.categorias = cats || [];
  E.productos = prods || [];
  E.estaciones = {};
  (ests || []).forEach((s) => { E.estaciones[s.id] = s; });
  if (!E.catSel && E.categorias.length) E.catSel = E.categorias[0].id;
  pintarCategorias();
  pintarProductos();
  return true;
}

function construirMesas() {
  const caja = $('mesa-chips');
  caja.innerHTML = '';
  for (let n = 1; n <= 8; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (E.mesa === n ? ' sel' : '');
    b.textContent = n;
    b.addEventListener('click', () => {
      E.mesa = n;
      caja.querySelectorAll('.chip').forEach((c) => c.classList.remove('sel'));
      b.classList.add('sel');
      pintarCarrito();
    });
    caja.appendChild(b);
  }
}

function pintarCategorias() {
  const nav = $('categorias');
  nav.innerHTML = '';
  E.categorias.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-chip' + (E.catSel === c.id ? ' sel' : '');
    b.textContent = c.nombre;
    b.addEventListener('click', () => {
      E.catSel = c.id;
      nav.querySelectorAll('.cat-chip').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      pintarProductos();
    });
    nav.appendChild(b);
  });
}

function pintarProductos() {
  const main = $('productos');
  main.innerHTML = '';
  E.productos.filter((p) => p.categoria_id === E.catSel).forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'prod';
    const nom = document.createElement('span');
    nom.className = 'prod-nombre'; nom.textContent = p.nombre;
    b.appendChild(nom);
    if (p.descripcion) {
      const d = document.createElement('span');
      d.className = 'prod-desc'; d.textContent = p.descripcion;
      b.appendChild(d);
    }
    const mas = document.createElement('span');
    mas.className = 'prod-mas'; mas.textContent = '+ Agregar';
    b.appendChild(mas);
    b.addEventListener('click', () => abrirHoja(p));
    main.appendChild(b);
  });
  if (!main.children.length) {
    main.innerHTML = '<p class="nota">No hay productos activos en esta categoría.</p>';
  }
}

/* ── Gramática de opciones ───────────────────────────────────
   La gramática vive en la base (mt_menu_productos.gramatica):
   opciones[] {clave, nombre, tipo:'una'|'varias', valores[{v,nombre}], pred}
   y combinaciones[] {cuando{}, precio} para el precio interno.
   · Una opción con UN solo valor ya está fijada por el producto:
     no se pregunta, se aplica sola.
   · Una opción sin valores (ej. sabor del agua) se escribe.
   · Lo que el producto no trae en su gramática NO se pregunta.    */
function opcionesDe(p) { return (p.gramatica && p.gramatica.opciones) || []; }

function selInicial(p) {
  const sel = {};
  opcionesDe(p).forEach((op) => {
    if (op.tipo === 'varias') sel[op.clave] = Array.isArray(op.pred) ? [...op.pred] : [];
    else if (op.valores && op.valores.length === 1) sel[op.clave] = op.valores[0].v;
    else if (op.valores && op.valores.length > 1) sel[op.clave] = op.pred ?? op.valores[0].v;
    else sel[op.clave] = ''; // texto libre (sabor, jugo…)
  });
  return sel;
}

function precioDe(p, sel) {
  const combos = (p.gramatica && p.gramatica.combinaciones) || [];
  for (const c of combos) {
    const ok = Object.entries(c.cuando || {}).every(([k, v]) => sel[k] === v);
    if (ok) return Number(c.precio);
  }
  return Number(p.precio_base);
}

function etiqueta(p, clave, v) {
  const op = opcionesDe(p).find((o) => o.clave === clave);
  if (!op) return v;
  const val = (op.valores || []).find((x) => x.v === v);
  return val ? val.nombre : v;
}

function resumenElecciones(p, sel) {
  const partes = [];
  opcionesDe(p).forEach((op) => {
    const v = sel[op.clave];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return;
    if (Array.isArray(v)) partes.push(v.map((x) => etiqueta(p, op.clave, x)).join(', '));
    else partes.push(etiqueta(p, op.clave, v));
  });
  return partes.join(' · ');
}

/* La estación de la partida: la del producto; 'equipo' = el burrero
   de la mesera; si esa estación está apagada hoy, se desvía a su
   gemela (desvio_a), como fijó la dueña en la base. */
function resolverEstacion(p) {
  let dest = p.estacion_destino || 'caja';
  if (dest === 'equipo') dest = E.sesion ? E.sesion.estacion : 'burrero1';
  let guardia = 0;
  while (guardia++ < 5) {
    const est = E.estaciones[dest];
    if (!est || est.activa || !est.desvio_a) break;
    dest = est.desvio_a;
  }
  return dest;
}

/* ── Hoja de opciones ────────────────────────────────────── */
function abrirHoja(p) {
  E.hoja = { producto: p, sel: selInicial(p), qty: 1 };
  $('hoja-nombre').textContent = p.nombre;
  $('hoja-desc').textContent = p.descripcion || '';
  $('hoja-para').value = '';
  $('hoja-nota').value = '';
  $('qty-num').textContent = '1';
  const caja = $('hoja-opciones');
  caja.innerHTML = '';
  opcionesDe(p).forEach((op) => {
    if (op.valores && op.valores.length === 1) return; // ya fijada por el producto
    const grupo = document.createElement('div');
    grupo.className = 'opcion-grupo';
    const t = document.createElement('p');
    t.className = 'opcion-titulo'; t.textContent = op.nombre;
    grupo.appendChild(t);
    if (!op.valores || !op.valores.length) {
      // Texto libre: el sabor del agua, el jugo…
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = 'Escribe el ' + op.nombre.toLowerCase();
      inp.style.cssText = 'padding:14px;border:1.5px solid var(--borde);border-radius:12px;width:100%';
      inp.addEventListener('input', () => { E.hoja.sel[op.clave] = inp.value.trim(); });
      grupo.appendChild(inp);
    } else {
      const fila = document.createElement('div');
      fila.className = 'opcion-chips';
      op.valores.forEach((val) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'op-chip';
        b.textContent = val.nombre;
        const pinta = () => {
          const sel = E.hoja.sel[op.clave];
          b.classList.toggle('sel',
            op.tipo === 'varias' ? (sel || []).includes(val.v) : sel === val.v);
        };
        pinta();
        b.addEventListener('click', () => {
          if (op.tipo === 'varias') {
            const arr = E.hoja.sel[op.clave] || (E.hoja.sel[op.clave] = []);
            const i = arr.indexOf(val.v);
            if (i >= 0) arr.splice(i, 1); else arr.push(val.v);
          } else {
            E.hoja.sel[op.clave] = val.v;
          }
          fila.querySelectorAll('.op-chip').forEach((_, idx) => {
            const v2 = op.valores[idx].v;
            const s2 = E.hoja.sel[op.clave];
            _.classList.toggle('sel',
              op.tipo === 'varias' ? (s2 || []).includes(v2) : s2 === v2);
          });
        });
        fila.appendChild(b);
      });
      grupo.appendChild(fila);
    }
    caja.appendChild(grupo);
  });
  $('hoja').classList.remove('oculta');
}
function cerrarHoja() { $('hoja').classList.add('oculta'); E.hoja = null; }
function hojaQty(d) {
  if (!E.hoja) return;
  E.hoja.qty = Math.min(20, Math.max(1, E.hoja.qty + d));
  $('qty-num').textContent = E.hoja.qty;
}

function agregarDeHoja() {
  if (!E.hoja) return;
  const { producto: p, sel, qty } = E.hoja;
  // Texto libre obligatorio cuando la opción no trae valores ni default
  for (const op of opcionesDe(p)) {
    if ((!op.valores || !op.valores.length) && !sel[op.clave]) {
      alert('Falta: ' + op.nombre + ' (hay que escribirlo).');
      return;
    }
  }
  E.carrito.push({
    producto: p,
    qty,
    elecciones: JSON.parse(JSON.stringify(sel)),
    para_quien: $('hoja-para').value.trim(),
    nota: $('hoja-nota').value.trim(),
  });
  cerrarHoja();
  pintarCarrito();
}

/* ── Carrito (la comanda en curso, sin precios) ──────────── */
function pintarCarrito() {
  const caja = $('carrito');
  const n = E.carrito.reduce((s, l) => s + l.qty, 0);
  caja.classList.toggle('oculta', !E.carrito.length);
  $('carrito-mesa').textContent = E.mesa ?? '—';
  $('carrito-conteo').textContent = n ? n + (n === 1 ? ' platillo' : ' platillos') : '';
  const ul = $('carrito-lista');
  ul.innerHTML = '';
  E.carrito.forEach((l, idx) => {
    const li = document.createElement('li');
    li.className = 'carrito-item';
    const info = document.createElement('div');
    info.className = 'ci-info';
    const nom = document.createElement('div');
    nom.className = 'ci-nombre';
    nom.textContent = l.producto.nombre;
    info.appendChild(nom);
    const res = resumenElecciones(l.producto, l.elecciones);
    if (res || l.nota) {
      const det = document.createElement('div');
      det.className = 'ci-detalle';
      det.textContent = [res, l.nota].filter(Boolean).join(' · ');
      info.appendChild(det);
    }
    if (l.para_quien) {
      const q = document.createElement('div');
      q.className = 'ci-quien';
      q.textContent = 'Para: ' + l.para_quien;
      info.appendChild(q);
    }
    li.appendChild(info);
    const ctrl = document.createElement('div');
    ctrl.className = 'ci-ctrl';
    const menos = document.createElement('button');
    menos.className = 'btn-qty'; menos.textContent = '−';
    menos.addEventListener('click', () => {
      l.qty = Math.max(1, l.qty - 1); pintarCarrito();
    });
    const num = document.createElement('span');
    num.className = 'ci-num'; num.textContent = l.qty;
    const mas = document.createElement('button');
    mas.className = 'btn-qty'; mas.textContent = '+';
    mas.addEventListener('click', () => { l.qty = Math.min(20, l.qty + 1); pintarCarrito(); });
    const quitar = document.createElement('button');
    quitar.className = 'btn-quitar'; quitar.textContent = '🗑'; quitar.title = 'Quitar';
    quitar.addEventListener('click', () => { E.carrito.splice(idx, 1); pintarCarrito(); });
    ctrl.append(menos, num, mas, quitar);
    li.appendChild(ctrl);
    ul.appendChild(li);
  });
}

/* ── Enviar la comanda ───────────────────────────────────────
   Se guarda en mt_comandas + mt_comanda_items. El precio de cada
   partida se calcula AQUÍ desde la gramática de la base (la base lo
   necesita para la cuenta de la dueña), pero en esta pantalla
   jamás se muestra. El folio lo asigna la base (trigger).        */
async function enviarComanda() {
  const err = $('enviar-error');
  err.classList.add('oculta');
  if (!E.mesa) { err.textContent = 'Primero elige la mesa.'; err.classList.remove('oculta'); return; }
  if (!E.carrito.length) return;
  const btn = $('btn-enviar');
  btn.disabled = true; btn.textContent = 'Enviando…';
  try {
    let total = 0;
    const items = E.carrito.map((l) => {
      const pu = precioDe(l.producto, l.elecciones);
      total += pu * l.qty;
      return {
        producto_id: l.producto.id,
        nombre: l.producto.nombre,
        qty: l.qty,
        elecciones: l.elecciones,
        para_quien: l.para_quien,
        nota: l.nota,
        precio_unit: pu,
        importe: pu * l.qty,
        estacion_destino: resolverEstacion(l.producto),
      };
    });
    const { data: comanda, error: e1 } = await sb.from('mt_comandas').insert({
      origen: 'local',
      turno_id: E.turno.id,
      sesion_id: E.sesion.id,
      mesera_id: E.user.id,
      mesa: E.mesa,
      tipo_entrega: 'mesa',
      nota: $('comanda-nota').value.trim(),
      total,
    }).select('id, folio').single();
    if (e1) throw e1;
    const filas = items.map((i) => ({ ...i, comanda_id: comanda.id }));
    const { error: e2 } = await sb.from('mt_comanda_items').insert(filas);
    if (e2) throw e2;
    E.carrito = [];
    $('comanda-nota').value = '';
    pintarCarrito();
    $('ok-folio').textContent = comanda.folio || '';
    $('modal-ok').classList.remove('oculta');
    cargarHistorial();
  } catch (e) {
    err.textContent = 'No se pudo enviar: ' + errorHumano(e);
    err.classList.remove('oculta');
  } finally {
    btn.disabled = false; btn.textContent = 'Enviar comanda ✓';
  }
}

/* ── Historial: SOLO sus comandas, desde la vista sin dinero ── */
function cambiarVista(v) {
  $('vista-comanda').classList.toggle('oculta', v !== 'comanda');
  $('vista-historial').classList.toggle('oculta', v !== 'historial');
  $('tab-comanda').classList.toggle('activa', v === 'comanda');
  $('tab-historial').classList.toggle('activa', v === 'historial');
  if (v === 'historial') cargarHistorial();
}

const ESTADO_TEXTO = {
  recibida: 'Recibida', confirmada: 'Confirmada', en_cocina: 'En cocina',
  lista: 'Lista', cobrada: 'Cobrada', cancelada: 'Cancelada',
};

async function cargarHistorial() {
  if (!E.sesion) return;
  const { data, error } = await sb
    .from('mt_v_mesera_comandas')
    .select('id, folio, mesa, tipo_entrega, nota, estado, creada_en')
    .gte('creada_en', E.sesion.entrada)
    .order('creada_en', { ascending: false }).limit(40);
  const ul = $('historial-lista');
  if (error) { ul.innerHTML = '<li class="error">No se pudo cargar tu historial.</li>'; return; }
  $('historial-vacio').classList.toggle('oculta', !!(data && data.length));
  ul.innerHTML = '';
  (data || []).forEach((c) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hist-item';
    const top = document.createElement('div');
    top.className = 'hist-top';
    const f = document.createElement('span');
    f.className = 'hist-folio';
    f.textContent = 'Folio ' + (c.folio || '—');
    const est = document.createElement('span');
    est.className = 'estado ' + c.estado;
    est.textContent = ESTADO_TEXTO[c.estado] || c.estado;
    top.append(f, est);
    const meta = document.createElement('div');
    meta.className = 'hist-meta';
    const hora = new Date(c.creada_en).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
    meta.textContent = 'Mesa ' + (c.mesa ?? '—') + ' · ' + hora + (c.nota ? ' · ' + c.nota : '');
    const detalle = document.createElement('ul');
    detalle.className = 'hist-items oculta';
    btn.append(top, meta, detalle);
    btn.addEventListener('click', async () => {
      if (!detalle.classList.contains('oculta')) { detalle.classList.add('oculta'); return; }
      if (!detalle.dataset.cargado) {
        const { data: items } = await sb
          .from('mt_comanda_items')
          .select('nombre, qty, para_quien, elecciones, producto_id')
          .eq('comanda_id', c.id);
        detalle.innerHTML = '';
        (items || []).forEach((i) => {
          const li2 = document.createElement('li');
          const prod = E.productos.find((p) => p.id === i.producto_id);
          const res = prod ? resumenElecciones(prod, i.elecciones || {}) : '';
          li2.textContent = i.qty + ' × ' + i.nombre +
            (res ? ' — ' + res : '') + (i.para_quien ? ' (para ' + i.para_quien + ')' : '');
          detalle.appendChild(li2);
        });
        detalle.dataset.cargado = '1';
      }
      detalle.classList.remove('oculta');
    });
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

function suscribirRealtime() {
  if (E.canal) return;
  try {
    E.canal = sb.channel('mesera-comandas')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'mt_comandas' },
        () => { if (E.sesion) cargarHistorial(); })
      .subscribe();
  } catch (_) { /* el botón Actualizar cubre el refresco manual */ }
}

/* ── PWA: service worker + instalación ───────────────────── */
function registrarSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
let promptInstalar = null;
function prepararInstalacion() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptInstalar = e;
    $('btn-instalar').classList.remove('oculta');
  });
  $('btn-instalar').addEventListener('click', async () => {
    if (!promptInstalar) return;
    promptInstalar.prompt();
    await promptInstalar.userChoice;
    promptInstalar = null;
    $('btn-instalar').classList.add('oculta');
  });
}
