// El correo del equipo que atiende las solicitudes.
const CORREO = 'contactomananaseguro@gmail.com';

const asunto = encodeURIComponent('Eliminar mi cuenta');
const cuerpo = encodeURIComponent('Hola, quiero que eliminen mi cuenta de Mañana Seguro y mis datos. Envío este correo desde la cuenta de Google con la que entro a la app.');
const enlace = `mailto:${CORREO}?subject=${asunto}&body=${cuerpo}`;
document.getElementById('correo').textContent = CORREO;
document.getElementById('correo-texto').href = enlace;
document.getElementById('boton-correo').href = enlace;
