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

document.getElementById('btn-login').addEventListener('click', async () => {
  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-pass').value;
  const err   = document.getElementById('login-error');
  const btn   = document.getElementById('btn-login');
  err.style.display = 'none';
  btn.textContent = 'Entrando...'; btn.disabled = true;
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
  } catch (e) {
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
          : 'Error de conexión. Comprueba tu red e inténtalo de nuevo.';
    err.style.display = 'block';
    btn.textContent = 'Entrar'; btn.disabled = false;
  }
});
document.getElementById('login-pass').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('btn-login').click();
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
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('main').style.display = 'block';
    document.getElementById('admin-email-display').textContent = user.email;
    document.getElementById('admin-initial').textContent = user.email[0].toUpperCase();
    cargarModulo('dashboard');
  } else {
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
