const NOMBRES = { registro: 'Registro', perfil: 'Perfil', meta: 'Meta', monto: 'Monto', deposito: 'Depósito' };
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === null ? '–' : `${n.toLocaleString('es-MX')} %`);

function token() { try { return sessionStorage.getItem('embudo-token'); } catch { return null; } }
function guardarToken(t) { try { t ? sessionStorage.setItem('embudo-token', t) : sessionStorage.removeItem('embudo-token'); } catch { /* storage no disponible */ } }

function mostrarError(msg) { $('error').textContent = msg; $('error').hidden = !msg; }

async function cargar() {
  const t = token();
  if (!t) return;
  mostrarError('');
  try {
    const r = await fetch('/api/embudo/resumen', { headers: { 'x-tablero-token': t } });
    if (r.status === 401) { guardarToken(null); throw new Error('Token incorrecto.'); }
    if (!r.ok) throw new Error('No se pudo leer el embudo. Intenta de nuevo.');
    pintar(await r.json());
  } catch (e) {
    mostrarError(e.message);
    $('acceso').hidden = !!token(); $('tablero').hidden = !token();
  }
}

function pintar({ pasos, generadoEn }) {
  $('acceso').hidden = true; $('tablero').hidden = false;
  const max = Math.max(1, ...pasos.map((p) => p.instalaciones));
  const cont = $('pasos'); cont.textContent = '';
  for (const p of pasos) {
    const fila = document.createElement('div'); fila.className = 'paso'; fila.setAttribute('role', 'listitem');
    const nombre = document.createElement('div'); nombre.className = 'nombre'; nombre.textContent = NOMBRES[p.paso] ?? p.paso;
    const pista = document.createElement('div'); pista.className = 'pista';
    const relleno = document.createElement('div'); relleno.className = 'relleno';
    relleno.style.width = `${(p.instalaciones / max) * 100}%`;
    pista.appendChild(relleno);
    const cifras = document.createElement('div'); cifras.className = 'cifras';
    const b = document.createElement('b'); b.textContent = p.instalaciones.toLocaleString('es-MX');
    const s = document.createElement('small');
    s.textContent = p.paso === 'registro' ? 'base' : `${fmt(p.desdeAnterior)} del anterior`;
    cifras.append(b, s);
    fila.setAttribute('aria-label', `${nombre.textContent}: ${p.instalaciones} instalaciones`);
    fila.append(nombre, pista, cifras);
    cont.appendChild(fila);
  }
  const reg = pasos.find((p) => p.paso === 'registro'), dep = pasos.find((p) => p.paso === 'deposito');
  $('kpi-registro').textContent = reg.instalaciones.toLocaleString('es-MX');
  $('kpi-deposito').textContent = dep.instalaciones.toLocaleString('es-MX');
  $('kpi-conv').textContent = fmt(dep.desdeRegistro);
  $('hora').textContent = `Actualizado ${new Date(generadoEn).toLocaleString('es-MX')}`;
}

$('acceso').addEventListener('submit', (e) => { e.preventDefault(); guardarToken($('token').value.trim()); $('token').value = ''; cargar(); });
$('actualizar').addEventListener('click', cargar);
$('salir').addEventListener('click', () => { guardarToken(null); $('tablero').hidden = true; $('acceso').hidden = false; });
cargar();
