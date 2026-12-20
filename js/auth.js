// ── FIREBASE CONFIG ──
const firebaseConfig = {
  apiKey: "AIzaSyAKCMY1rYNzqFGoqDprOiMC2MyCNYILQsw",
  authDomain: "mi-barrio-vivo-ba557.firebaseapp.com",
  projectId: "mi-barrio-vivo-ba557",
  storageBucket: "mi-barrio-vivo-ba557.firebasestorage.app",
  messagingSenderId: "610698988883",
  appId: "1:610698988883:web:mibarriovivo"
};
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db   = firebase.firestore();
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);

// ── UTILS (globales para todos los módulos) ──
// Cualquier campo que venga de un documento de Firestore (comercios,
// Publicaciones, usuarios...) puede contener HTML arbitrario -- las reglas
// de Firestore restringen qué campos escribe un comercio, no qué valor
// tiene cada uno. Escapar siempre antes de interpolar en innerHTML.
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
// Para valores metidos como argumento dentro de onclick="f(...)":
// escapeHtml() NO basta ahí -- el navegador decodifica &#39; de vuelta a '
// antes de ejecutar el JS del atributo, así que un valor con comillas
// rompía la cadena e inyectaba código (auditoría 20/12/2026). JSON.stringify
// produce un literal JS válido y escapeHtml lo protege dentro del atributo.
// Uso: onclick="eliminarPub(${jsArg(p.id)})" (sin comillas alrededor).
function jsArg(v) {
  return escapeHtml(JSON.stringify(String(v ?? '')));
}
function toast(msg, type = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show ' + type;
  setTimeout(() => t.className = '', 3200);
}
function timeAgo(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const diff = Math.floor((Date.now() - d) / 1000);
  if (diff < 60) return 'ahora';
  if (diff < 3600) return Math.floor(diff / 60) + 'm';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h';
  return Math.floor(diff / 86400) + 'd';
}
function formatDate(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function vencInfo(ts) {
  if (!ts) return { texto: '—', clase: '' };
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  // floor, no ceil -- así coincide con gestionarVencimientoPlanes (backend,
  // el aviso de email/push) y ComercioModel.diasRestantes (app Flutter),
  // que ya usan floor. Con ceil, el panel admin mostraba sistemáticamente
  // un día más que el aviso real en cuanto sobraba cualquier fracción de
  // día (detectado 18/08/2026 comprobando por qué un aviso decía "vence en
  // 3 días" y la app mostraba 4 -- ese desfase concreto resultó ser de otra
  // causa, pero esta inconsistencia de fórmula sí era real, aquí).
  const dias = Math.floor((d - new Date()) / 86400000);
  if (dias < 0) return { texto: 'Caducado ' + formatDate(ts), clase: 'vence-caducado' };
  if (dias <= 7) return { texto: `Vence en ${dias}d (${formatDate(ts)})`, clase: 'vence-pronto' };
  return { texto: formatDate(ts), clase: 'vence-ok' };
}

// ── LOGIN ──
// Timeout explícito -- sin él, si signInWithEmailAndPassword/getIdTokenResult
// se quedan colgados (red intermitente, o el SDK esperando indefinidamente a
// que setPersistence termine de escribir en IndexedDB, algo habitual en modo
// privado o con el almacenamiento particionado del navegador), la promesa
// nunca resuelve ni rechaza: el catch no llega a ejecutarse nunca y el botón
// se queda en "Entrando..." para siempre, sin ningún mensaje de error.
function conTimeout(promise, ms, mensaje) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(mensaje)), ms)),
  ]);
}

// ── POLÍTICA DE CONTRASEÑA DEL PANEL ──
// Diciembre 2026: el panel da acceso total a la plataforma (regla comodín de
// firestore.rules + funciones de admin), así que su contraseña no puede ser
// débil. Firebase Auth no deja al navegador leer la contraseña guardada, así
// que la única ocasión de comprobarla es cuando el admin la escribe al
// entrar: si no cumple, no se abre el panel hasta cambiarla. No se aplica a
// comercios ni vecinos (la app tiene su propio registro); por eso se hace
// aquí y no con la política de contraseñas global del proyecto de Firebase.
const POLITICA_PASS = [
  { txt: 'Al menos 14 caracteres', ok: (p) => p.length >= 14 },
  { txt: 'Una letra minúscula', ok: (p) => /[a-z]/.test(p) },
  { txt: 'Una letra mayúscula', ok: (p) => /[A-Z]/.test(p) },
  { txt: 'Un número', ok: (p) => /\d/.test(p) },
  { txt: 'Un símbolo (!, #, %, ...)', ok: (p) => /[^A-Za-z0-9]/.test(p) },
  { txt: 'Que no contenga tu email ni "vitryna"', ok: (p, email) => {
      const q = p.toLowerCase();
      const usuario = (email || '').split('@')[0].toLowerCase();
      return p.length > 0 && !q.includes('vitryna') && !(usuario.length >= 3 && q.includes(usuario));
    } },
];
function cumplePolitica(pass, email) {
  return POLITICA_PASS.every((r) => r.ok(pass, email));
}
// Recuerda en este navegador que la contraseña de ESTE admin ya se comprobó.
// Sin esto, una sesión abierta antes de la política (o tras cerrar la pestaña
// en la pantalla de cambio) entraría directa sin pasar nunca por el control.
const clavePassOk = (uid) => 'vitryna_admin_pass_ok_' + uid;

// Pide al navegador que guarde la credencial en su gestor. En Chrome/Edge
// muestra el aviso "¿Guardar contraseña?" aunque el login no recargue la
// página; Firefox y Safari ya lo detectan solos al enviarse el <form>.
async function guardarEnGestor(email, password) {
  try {
    if (window.PasswordCredential && navigator.credentials?.store) {
      await navigator.credentials.store(new PasswordCredential({ id: email, password, name: email }));
    }
  } catch (_) { /* el usuario puede rechazarlo; no es un error */ }
}

// Contraseña aleatoria de 20 caracteres con crypto.getRandomValues (nunca
// Math.random), sin caracteres ambiguos (0/O, 1/l/I) y con al menos uno de
// cada tipo, para cuando el navegador no sugiera una por sí mismo.
function generarPassSegura() {
  const grupos = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#$%&*+-=?@_'];
  const todos = grupos.join('');
  const azar = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
  const chars = grupos.map((g) => g[azar(g.length)]);
  while (chars.length < 20) chars.push(todos[azar(todos.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = azar(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

function entrarAlPanel(user) {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('main').style.display = 'block';
  document.getElementById('admin-email-display').textContent = user.email;
  document.getElementById('admin-initial').textContent = user.email[0].toUpperCase();
  cargarModulo('dashboard');
}

function pintarReglas() {
  const pass = document.getElementById('cambio-pass').value;
  const email = document.getElementById('cambio-username').value;
  document.getElementById('pass-reglas').innerHTML = POLITICA_PASS
    .map((r) => `<li class="${r.ok(pass, email) ? 'ok' : ''}">${escapeHtml(r.txt)}</li>`).join('');
}

function mostrarCambioPass(email) {
  document.getElementById('login-form').style.display = 'none';
  document.getElementById('cambio-pass-form').style.display = 'block';
  document.getElementById('cambio-username').value = email;
  pintarReglas();
  document.getElementById('cambio-pass').focus();
}

// Mientras el submit del login está en marcha, onAuthStateChanged no debe
// abrir el panel por su cuenta: primero hay que comprobar claim + política.
let loginEnCurso = false;
let recargandoTrasSalir = false;

document.getElementById('login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-pass').value;
  const err   = document.getElementById('login-error');
  const btn   = document.getElementById('btn-login');
  err.style.display = 'none';
  btn.textContent = 'Entrando...'; btn.disabled = true;
  loginEnCurso = true;
  try {
    const cred = await conTimeout(
      auth.signInWithEmailAndPassword(email, pass), 5000,
      'timeout-login'
    );
    // La autoridad es el custom claim de Firebase Auth (admin:true), no un
    // documento de Firestore -- signInWithEmailAndPassword ya emite un token
    // fresco, así que el claim viene actualizado sin necesitar forzar refresh.
    const idTokenResult = await conTimeout(
      cred.user.getIdTokenResult(), 5000,
      'timeout-login'
    );
    if (!idTokenResult.claims.admin) {
      await auth.signOut();
      throw new Error('Esta cuenta no tiene permisos de administrador.');
    }
    if (!cumplePolitica(pass, email)) {
      // Sesión ya iniciada, pero el panel no se abre hasta cambiarla.
      btn.textContent = 'Entrar'; btn.disabled = false;
      mostrarCambioPass(email);
      return;
    }
    localStorage.setItem(clavePassOk(cred.user.uid), '1');
    await guardarEnGestor(email, pass);
    loginEnCurso = false;
    entrarAlPanel(cred.user);
  } catch (e) {
    loginEnCurso = false;
    const esCredenciales = e.code && (
      e.code.includes('wrong-password') ||
      e.code.includes('user-not-found') ||
      e.code.includes('invalid-credential') ||
      e.code.includes('invalid-email')
    );
    err.textContent = e.message.includes('permisos')
      ? e.message
      : e.message === 'timeout-login'
        ? 'El inicio de sesión está tardando demasiado. Comprueba tu conexión (o prueba fuera del modo privado/incógnito) e inténtalo de nuevo.'
        : esCredenciales
          ? 'Email o contraseña incorrectos.'
          : e.code === 'auth/too-many-requests'
            ? 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.'
            : 'Error de conexión. Comprueba tu red e inténtalo de nuevo.';
    err.style.display = 'block';
    btn.textContent = 'Entrar'; btn.disabled = false;
  }
});

document.getElementById('cambio-pass').addEventListener('input', pintarReglas);

document.querySelectorAll('.pass-ver').forEach((b) => b.addEventListener('click', () => {
  const input = document.getElementById(b.dataset.target);
  const ver = input.type === 'password';
  input.type = ver ? 'text' : 'password';
  b.textContent = ver ? 'Ocultar' : 'Ver';
  b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
}));

document.getElementById('btn-sugerir-pass').addEventListener('click', () => {
  const nueva = generarPassSegura();
  const p1 = document.getElementById('cambio-pass');
  p1.value = nueva;
  document.getElementById('cambio-pass2').value = nueva;
  // Visible para que el admin vea qué se va a guardar; el gestor la captura
  // igualmente al pulsar "Guardar y entrar".
  p1.type = 'text';
  const verBtn = document.querySelector('.pass-ver[data-target="cambio-pass"]');
  verBtn.textContent = 'Ocultar';
  pintarReglas();
});

document.getElementById('cambio-pass-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = document.getElementById('cambio-username').value;
  const nueva = document.getElementById('cambio-pass').value;
  const repe  = document.getElementById('cambio-pass2').value;
  const err   = document.getElementById('cambio-error');
  const btn   = document.getElementById('btn-cambio-pass');
  err.style.display = 'none';
  const fallo = (msg) => { err.textContent = msg; err.style.display = 'block'; };
  if (!cumplePolitica(nueva, email)) return fallo('La contraseña no cumple todos los requisitos.');
  if (nueva !== repe) return fallo('Las dos contraseñas no coinciden.');
  if (nueva === document.getElementById('login-pass').value) return fallo('La nueva contraseña tiene que ser distinta de la actual.');
  btn.textContent = 'Guardando...'; btn.disabled = true;
  try {
    const user = auth.currentUser;
    if (!user) throw Object.assign(new Error('sin-sesion'), { code: 'auth/requires-recent-login' });
    await conTimeout(user.updatePassword(nueva), 8000, 'timeout-login');
    localStorage.setItem(clavePassOk(user.uid), '1');
    document.getElementById('login-pass').value = '';
    await guardarEnGestor(email, nueva);
    loginEnCurso = false;
    entrarAlPanel(user);
  } catch (e) {
    btn.textContent = 'Guardar y entrar'; btn.disabled = false;
    fallo(e.code === 'auth/requires-recent-login'
      ? 'La sesión ha caducado. Pulsa "Cancelar y salir" y vuelve a entrar.'
      : e.code === 'auth/weak-password' || e.code === 'auth/password-does-not-meet-requirements'
        ? 'Firebase ha rechazado la contraseña por débil. Prueba con otra.'
        : 'No se pudo cambiar la contraseña. Comprueba tu conexión e inténtalo de nuevo.');
  }
});

document.getElementById('btn-cambio-cancelar').addEventListener('click', () => {
  auth.signOut().finally(() => location.reload());
});
// Recarga completa tras signOut -- en la misma pestaña (SPA, sin reload), un
// signOut() seguido de un signInWithEmailAndPassword() posterior puede dejar
// el estado interno del SDK de Auth a medias y el siguiente login se cuelga
// sin llegar ni siquiera a disparar el timeout (problema conocido del SDK,
// no arreglable solo con el timeout). Forzar un reload garantiza que el
// próximo login arranca con una instancia de Auth/Firestore limpia.
document.getElementById('btn-logout').addEventListener('click', () => {
  auth.signOut().finally(() => location.reload());
});

auth.onAuthStateChanged(user => {
  if (user) {
    // El submit del login decide él mismo si se abre el panel.
    if (loginEnCurso) return;
    // Sesión restaurada sin que su contraseña haya pasado nunca el control
    // de la política en este navegador: hay que volver a entrar (una sola
    // vez) para comprobarla. Reload tras signOut, igual que btn-logout.
    if (!localStorage.getItem(clavePassOk(user.uid))) {
      recargandoTrasSalir = true;
      sessionStorage.setItem('vitryna_admin_aviso_relogin', '1');
      auth.signOut().finally(() => location.reload());
      return;
    }
    entrarAlPanel(user);
  } else {
    // Este mismo signOut dispara onAuthStateChanged(null) ANTES de la
    // recarga: el aviso se muestra en la página nueva, no en esta.
    if (recargandoTrasSalir) return;
    if (sessionStorage.getItem('vitryna_admin_aviso_relogin')) {
      sessionStorage.removeItem('vitryna_admin_aviso_relogin');
      const err = document.getElementById('login-error');
      err.textContent = 'Por seguridad, vuelve a iniciar sesión para comprobar tu contraseña.';
      err.style.display = 'block';
    }
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('main').style.display = 'none';
  }
});

// ── CARGA DINÁMICA DE MÓDULOS ──
// "mantenimiento" no tiene js/mantenimiento.js -- su lógica (analizarHuerfanos,
// limpiarHuerfanos...) va inline en index.html, cargada ya con la página. Sin
// marcarlo aquí, cargarModulo intentaba buscar ese fichero inexistente cada
// vez que se entraba en la sección (404 + error en consola, sin romper nada
// porque las funciones ya estaban disponibles desde el principio).
const modulosCargados = { mantenimiento: true };
const modulosCargando = {};
function cargarModulo(nombre) {
  if (modulosCargados[nombre]) {
    // Ya cargado — ejecutar directamente la función de carga
    ejecutarSeccion(nombre);
    return;
  }
  // modulosCargados[nombre] solo se pone a true dentro de s.onload, que es
  // asíncrono -- un clic repetido en el nav antes de que la primera carga
  // termine (p.ej. doble clic) inyectaba el <script> una segunda vez (cada
  // una con su propio ?t= distinto, así que el navegador no las deduplica),
  // ejecutando el módulo entero dos veces por completo, incluidos los
  // listeners que registra. modulosCargando corta la segunda inyección.
  if (modulosCargando[nombre]) return;
  modulosCargando[nombre] = true;
  const s = document.createElement('script');
  s.src = `js/${nombre}.js?t=${Date.now()}`;
  s.onload = () => {
    modulosCargados[nombre] = true;
    ejecutarSeccion(nombre);
  };
  document.head.appendChild(s);
}
function ejecutarSeccion(nombre) {
  const fnMap = {
    dashboard:     () => typeof loadDashboard     === 'function' && loadDashboard(),
    comercios:     () => typeof loadComercios     === 'function' && loadComercios(),
    vecinos:       () => typeof loadVecinos       === 'function' && loadVecinos(),
    publicaciones: () => typeof loadPublicaciones === 'function' && loadPublicaciones(),
    spam:          () => typeof loadSpam          === 'function' && loadSpam(),
    colaboradores: () => typeof loadColaboradores === 'function' && loadColaboradores(),
    captadores:    () => typeof loadCaptadores    === 'function' && loadCaptadores(),
    redirecciones: () => typeof loadRedirecciones === 'function' && loadRedirecciones(),
    finanzas:      () => typeof loadFinanzas      === 'function' && loadFinanzas(),
    estadisticas:  () => typeof loadEstadisticas === 'function' && loadEstadisticas(),
    mantenimiento: () => typeof cargarUltimoAnalisisHuerfanos === 'function' && cargarUltimoAnalisisHuerfanos(),
    config:        () => typeof loadConfig        === 'function' && loadConfig(),
  };
  if (fnMap[nombre]) fnMap[nombre]();
}

// ── NAVEGACIÓN ──
const seccionMeta = {
  dashboard:     { title: 'Dashboard',       sub: 'Resumen general de la plataforma' },
  comercios:     { title: 'Comercios',        sub: 'Gestión de comercios registrados' },
  vecinos:       { title: 'Vecinos',          sub: 'Usuarios de la plataforma' },
  publicaciones: { title: 'Publicaciones',    sub: 'Moderación de contenido' },
  spam:          { title: 'Posible Spam',     sub: 'Publicaciones repetidas o muy seguidas en el tiempo' },
  colaboradores: { title: 'Colaboradores',    sub: 'Entidades institucionales del barrio' },
  captadores:    { title: 'Captadores',       sub: 'Campaña de captación de vecinos' },
  redirecciones: { title: 'Redirecciones QR', sub: 'Códigos de las tarjetas QR/NFC de reseñas' },
  finanzas:      { title: 'Finanzas',         sub: 'Ingresos y facturación' },
  estadisticas:  { title: 'Estadísticas',     sub: 'Métricas de uso detalladas' },
  mantenimiento: { title: 'Mantenimiento',    sub: 'Limpieza y gestión de datos' },
  config:        { title: 'Configuración',    sub: 'Parámetros de la aplicación' },
};
function cerrarSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('visible');
}

document.getElementById('btn-hamburger').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebar-overlay').classList.toggle('visible');
});

document.getElementById('sidebar-overlay').addEventListener('click', cerrarSidebar);

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    const sec = item.dataset.section;
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.getElementById('section-' + sec).classList.add('active');
    document.getElementById('topbar-title').textContent = seccionMeta[sec].title;
    document.getElementById('topbar-sub').textContent   = seccionMeta[sec].sub;
    cargarModulo(sec);
    cerrarSidebar();
  });
});

// Cerrar modales al click fuera
document.getElementById('modal-comercio').addEventListener('click', e => {
  if (e.target === e.currentTarget) cerrarModalComercio();
});
document.getElementById('modal-colaborador').addEventListener('click', e => {
  if (e.target === e.currentTarget) cerrarModalColab();
});
