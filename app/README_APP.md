# 🏛️ ProviTech Solutions | Hub Providencia

**Plataforma Web Full-Stack en Tiempo Real de Identidad Única, Reserva Inteligente, Tótem iPad Anti-Fantasmas y Analítica Municipal NoSQL**

- **Proyecto Capstone**: Universidad Mayor
- **Contraparte**: Equipo de Administración y Coordinación de Espacios y Laboratorios — **Hub Providencia** (Ilustre Municipalidad de Providencia, Chile)
- **Integrantes del Equipo**:
  - Luckas Ariel Asencio Vargas
  - Felipe Andrés Barrios Dos Santos
  - José Ignacio Bernal Suárez

---

## 📌 Problemática Resuelta (Levantamiento en Terreno)

1. **Ausencia de calendario visible**: Los vecinos y emprendedores debían asistir presencialmente o enviar correos para saber si un laboratorio o sala estaba disponible.
2. **Registro diario por formulario QR con “datos sucios”**: RUTs mal digitados y ocupaciones ingresadas en texto libre impedían generar reportes limpios.
3. **“Reservas Fantasma” (No-Shows)**: Al tratarse de espacios municipales gratuitos, la inasistencia no tenía costo y dejaba bloques bloqueados e inutilizados.
4. **Falta de trazabilidad y métricas en tiempo real**: Sin indicadores de ocupación efectiva, tasa de inasistencia ni curvas de horario punta.

### Solución Implementada
- **Identidad Única (`/`)**: Registro único con validación de **RUT chileno (Módulo 11)** en cliente y servidor, listas cerradas estandarizadas (sin campos de texto libre) y generación de una **Credencial Digital con código QR real** que codifica un **token opaco (`prov_qr_...`)**, protegiendo el RUT del usuario.
- **Catálogo y Reserva Inteligente (`/catalogo`)**: Motor de reglas diferenciadas por espacio (09:00 a 18:00 hrs) sincronizado en tiempo real por **Socket.IO**.
- **Tótem de Recepción iPad (`/totem`)**: Interfaz táctil a pantalla completa con lector de cámara QR (`html5-qrcode`) y teclado numérico táctil de RUT (con enmascaramiento de privacidad `12.345.***-5`), retorno automático por inactividad (15 s), alerta de desconexión con reconexión automática y **temporizador de tolerancia de 15 minutos en el servidor** que libera automáticamente los bloques no confirmados a `liberada_no_show`.
- **Panel Admin Municipal (`/admin`)**: Protegido con PIN (`ADMIN_PIN`), muestra los 4 KPIs oficiales, 2 gráficos en tiempo real con Chart.js, interruptor del **Modo Demo** y un **Inspector de Base de Datos NoSQL** con vista en vivo de las colecciones `usuarios`, `espacios_reglas` y `reservas_trazabilidad`.

---

## 🗂️ Estructura del Proyecto

```text
Provitech_Solutions/
├── .env.example                  # Plantilla de variables de entorno
├── .gitignore                    # Excluye node_modules/, .env y .data/
├── package.json                  # Dependencias y scripts de ejecución
├── Procfile                      # Configuración de arranque para Railway / Render
├── render.yaml                   # Blueprint de despliegue en Render
├── README.md                     # Documentación completa en español
├── prototype/
│   └── index.prototype.html      # Respaldo intacto del prototipo original
├── src/
│   ├── server.js                 # Servidor HTTP + Express + Socket.IO (escucha en 0.0.0.0)
│   ├── config/
│   │   └── db.js                 # Conexión a MongoDB (Local/Atlas) + respaldo NoSQL persistente
│   ├── utils/
│   │   ├── rut.js                # Validación Módulo 11, formateo, máscara y listas cerradas
│   │   └── reglasEspacios.js     # Reglas de negocio por espacio y cálculo de tolerancia (15 min)
│   ├── services/
│   │   ├── seed.js               # Semillas de prueba (100% ficticias, nunca datos reales)
│   │   └── toleranceWorker.js    # Proceso en servidor (cada 2s) que libera reservas > 15 min
│   └── routes/
│       └── api.js                # API REST completa (/api/usuarios, /api/disponibilidad, /api/reservas, /api/checkin, /api/admin/*)
└── public/                       # Aplicación Frontend Multipágina (HTML + Tailwind + Lucide + JS)
    ├── manifest.json             # Web App Manifest para instalar /totem en iPadOS a pantalla completa
    ├── icons/
    │   └── icon.svg              # Ícono institucional para iOS / PWA
    ├── css/
    │   └── app.css               # Estilos, animaciones y ajustes táctiles para iPad
    ├── js/
    │   ├── shared.js             # Reloj sincronizado con servidor, cliente Socket.IO, RUT y barra multipágina
    │   ├── identidad.js          # Controlador de Identidad Única y Credencial QR real
    │   ├── catalogo.js           # Controlador de Catálogo, Agenda y Mis Reservas
    │   ├── totem.js              # Controlador del Tótem iPad (cámara QR, teclado táctil, inactividad)
    │   └── admin.js              # Controlador del Panel Admin Municipal (PIN, KPIs, Chart.js, NoSQL)
    ├── index.html                # Página 1 (/): Identidad Única, Credencial QR y Mis Reservas
    ├── catalogo.html             # Página 2 (/catalogo): Catálogo y Agenda Inteligente de Espacios
    ├── totem.html                # Página 3 (/totem): Tótem de Recepción para iPad
    └── admin.html                # Página 4 (/admin): Panel Admin Municipal protegido con PIN
```

---

## ⚙️ Reglas de Negocio Validadas en el Servidor (09:00 – 18:00 hrs)

| Espacio / Laboratorio | ID Unidad | Modalidad y Reglas Validadas en Servidor |
| :--- | :--- | :--- |
| **Laboratorio Impresión 3D** | `imp3d` | Por cupos: **Corto (1–2 h)** con último inicio a las `16:00` o **Largo (3–5 h)** con último inicio a las `13:00`. Solo requiere 30–45 min presenciales de configuración. |
| **Laboratorio Corte Láser** | `laser` | Bloques rígidos de **30 minutos** (`09:00` a `17:30`), sin extensiones. |
| **Sala de Reuniones 1** | `sala1` | Bloques de **1 hora**, aforo de **5 personas**, ventana máxima de **7 días de anticipación**. |
| **Sala de Reuniones 4** | `sala4` | Bloques de **1 hora**, aforo de **15 personas**, ventana máxima de **7 días de anticipación**. |
| **Cowork** | `cowork` | **Pase diario de uso libre** (`09:00–18:00`), aforo máximo de **40 cupos diarios**. |
| **Lab Videojuegos** | `gamer` | **Pase diario de uso libre** (`09:00–18:00`), aforo máximo de **12 cupos diarios**. |

- **Regla de Check-in Anti-Fantasmas**: Toda reserva del día tiene **15 minutos de tolerancia** para confirmar asistencia en `/totem` (por cámara QR o RUT). El proceso `toleranceWorker.js` en el servidor revisa cada 2 segundos según la hora del servidor; si el tiempo expira, cambia el estado a `liberada_no_show`, registra los eventos `tolerancia_expirada` y `bloque_liberado_automaticamente` en `reservas_trazabilidad` y libera el bloque de inmediato por Socket.IO.

---

## 🚀 Instalación y Ejecución Local

### 1. Requisitos previos
- **Node.js** v18 o superior (`node -v`).
- **MongoDB** local (`mongodb://127.0.0.1:27017/hub_providencia`) o una cuenta gratuita en **MongoDB Atlas**.
  > **Nota para desarrollo rápido**: Si no tienes `mongod` corriendo localmente en tu computador, el servidor activará automáticamente su motor documental NoSQL persistente en `.data/hub_providencia_nosql.json` con exactamente las mismas 3 colecciones (`usuarios`, `espacios_reglas`, `reservas_trazabilidad`).

### 2. Clonar e instalar dependencias
```bash
npm install
```

### 3. Configurar variables de entorno (`.env`)
Copia el archivo de ejemplo `.env.example` a `.env`:
```bash
cp .env.example .env
```

Variables disponibles en `.env`:
```env
# Puerto del servidor HTTP y Socket.IO
PORT=3000

# URI de MongoDB (local para desarrollo o MongoDB Atlas para el piloto)
MONGODB_URI=mongodb://127.0.0.1:27017/hub_providencia

# PIN de seguridad para desbloquear /admin
ADMIN_PIN=2026

# Modo Demo:
# true  = la cuenta regresiva de 15 min comienza apenas se crea la reserva (ideal para presentaciones)
# false = la cuenta regresiva de 15 min corre a partir de la hora de inicio del bloque
DEMO_MODE=true
```
> ⚠️ **Importante**: El archivo `.env` está incluido en `.gitignore` y **nunca** debe subirse al repositorio Git.

### 4. Iniciar el servidor
```bash
npm start
```
Para desarrollo con recarga automática:
```bash
npm run dev
```

Al iniciar, la consola mostrará las rutas locales y la IP en la red Wi-Fi para el iPad:
```text
🌐 Portal Usuario (Identidad): http://localhost:3000/
📅 Catálogo y Agenda:          http://localhost:3000/catalogo
📱 Tótem iPad (Local):         http://localhost:3000/totem
📶 Tótem iPad (Red Wi-Fi):     http://<TU_IP_LOCAL>:3000/totem
📊 Panel Admin Municipal:      http://localhost:3000/admin (PIN: 2026)
```

---

## 📱 Guía para el iPad (Tótem de Recepción en `/totem`)

### Paso 1: Probar en la misma red Wi-Fi (IP Local)
1. Conecta el computador que ejecuta el servidor y el **iPad** a la misma red Wi-Fi.
2. Mira en la terminal del servidor la línea `📶 Tótem iPad (Red Wi-Fi): http://192.168.x.x:3000/totem`.
3. Abre **Safari** en el iPad e ingresa esa dirección. Verás el tótem conectado en tiempo real vía Socket.IO (teclado táctil de RUT, lista de reservas enmascaradas y cuentas regresivas sincronizadas con el servidor).

### Paso 2: Habilitar HTTPS para usar la Cámara Lectora de QR en el iPad
Por políticas de seguridad de Apple (WebKit / Safari en iPadOS), el acceso a la cámara (`navigator.mediaDevices.getUserMedia`) **solo se permite en orígenes `https://`** (o `localhost`).

Para probar la cámara del iPad desde tu servidor local antes de subirlo a la nube, abre una segunda terminal y levanta un túnel HTTPS gratuito con **Cloudflare Tunnel** o **ngrok**:

#### Opción A — Cloudflare Tunnel (Recomendado, sin cuenta requerida)
```bash
# Instalar cloudflared en macOS con Homebrew:
brew install cloudflared

# Exponer el puerto 3000 con HTTPS:
cloudflared tunnel --url http://localhost:3000
```
Cloudflare entregará una URL pública segura del tipo `https://xxxx-xxxx.trycloudflare.com`. Abre `https://xxxx-xxxx.trycloudflare.com/totem` en el Safari del iPad y toca **"Cámara QR" → "Activar Cámara del iPad"** para escanear el código QR real de cualquier credencial generada en `/`.

#### Opción B — ngrok
```bash
brew install ngrok
ngrok http 3000
```
Abre la URL `https://xxxx.ngrok-free.app/totem` en el iPad.

---

### Paso 3: Instalar `/totem` a Pantalla Completa en el iPad (Modo Web App / PWA)
El proyecto incluye `public/manifest.json` y los meta tags de iOS (`apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="black-translucent"`). Para que el tótem funcione como una app nativa sin barra de direcciones de Safari:

1. Abre la URL de `/totem` (`https://.../totem`) en **Safari** desde el iPad.
2. Toca el botón **Compartir** (el cuadrado con la flecha hacia arriba en la barra superior de Safari).
3. Selecciona **"Agregar a pantalla de inicio"** (*Add to Home Screen*).
4. Confirma el nombre **"Tótem Hub"** y toca **Agregar**.
5. Abre el nuevo ícono **"Tótem Hub"** desde el escritorio del iPad: se ejecutará a **pantalla completa** (`standalone`), sin pestañas ni barra de navegación.

---

### Paso 4: Cómo activar **Acceso Guiado (Guided Access)** en iPadOS (Modo Kiosco en Recepción)
Para dejar el iPad fijo en el mesón de recepción del Hub Providencia sin que ningún visitante pueda salir de la aplicación ni cambiar de ventana:

1. En el iPad, ve a **Configuración (Ajustes) → Accesibilidad → Acceso guiado**.
2. Activa el interruptor **Acceso guiado**.
3. Toca **Configuración de código** → **Definir código de Acceso guiado** y establece un PIN de 6 dígitos (o activa Touch ID / Face ID para finalizar).
4. Activa **Función rápida de accesibilidad** para poder iniciarlo con triple clic.
5. Abre la app **"Tótem Hub"** (`/totem`) desde la pantalla de inicio del iPad.
6. **Presiona 3 veces seguidas el botón superior (encendido)** (o el botón de inicio en iPads con botón físico).
7. En las opciones de la esquina inferior izquierda (**Opciones**), asegúrate de:
   - Desactivar **Botón superior / Botón de reposo**.
   - Desactivar **Botones de volumen**.
   - Mantener activado **Táctil** (Touch) y **Teclados** (o usar únicamente el teclado táctil integrado en pantalla).
   - Configurar **Límite de tiempo**: Ninguno (y en *Ajustes → Pantalla y brillo → Bloqueo automático*, seleccionar **Nunca** mientras esté conectado a corriente).
8. Toca **Iniciar** en la esquina superior derecha. El iPad quedará bloqueado exclusivamente en el Tótem de Recepción.
9. Para salir del modo kiosco, presiona **3 veces el botón superior** e ingresa el PIN de Acceso Guiado.

---

## ☁️ Despliegue en la Nube (Render o Railway + MongoDB Atlas)

Al desplegar en **Render** o **Railway**, obtienes automáticamente un dominio **`https://`** permanente para el piloto, lo que permite abrir `/totem` en el iPad con cámara QR activa desde cualquier conexión a internet.

### 1. Configurar Base de Datos en MongoDB Atlas (Gratis · Tier M0)
1. Crea una cuenta en [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) y crea un nuevo clúster gratuito (**M0 Free**).
2. En **Database Access**, crea un usuario de base de datos (ej. `provitech_app`) con contraseña segura y permisos `Read and write to any database`.
3. En **Network Access**, haz clic en **Add IP Address** y selecciona **Allow Access from Anywhere (`0.0.0.0/0`)** para que Render o Railway puedan conectarse.
4. En **Database → Connect → Drivers**, copia la cadena de conexión y reemplaza `<password>` y el nombre de la base de datos `hub_providencia`:
   ```text
   mongodb+srv://provitech_app:<TU_PASSWORD>@cluster0.xxxxx.mongodb.net/hub_providencia?retryWrites=true&w=majority
   ```

### 2. Opción A: Desplegar en Render (con `render.yaml` incluido)
1. Sube este repositorio a **GitHub** (verificando con `git status` que `.env` **no** esté incluido).
2. En [Render](https://render.com/), haz clic en **New + → Web Service** y conecta tu repositorio de GitHub.
3. Configuración del servicio:
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. En la sección **Environment Variables**, agrega:
   - `MONGODB_URI`: `mongodb+srv://...` (tu URI de MongoDB Atlas)
   - `ADMIN_PIN`: `2026` (o el PIN municipal elegido)
   - `DEMO_MODE`: `true`
5. Haz clic en **Create Web Service**. En ~2 minutos tendrás tu URL HTTPS lista (`https://provitech-hub-providencia.onrender.com`):
   - Portal Vecinos: `https://provitech-hub-providencia.onrender.com/`
   - Catálogo: `https://provitech-hub-providencia.onrender.com/catalogo`
   - Tótem iPad: `https://provitech-hub-providencia.onrender.com/totem`
   - Panel Admin: `https://provitech-hub-providencia.onrender.com/admin`

### 3. Opción B: Desplegar en Railway (con `Procfile` incluido)
1. Entra a [Railway](https://railway.app/) → **New Project → Deploy from GitHub repo** y selecciona tu repositorio.
2. En la pestaña **Variables** del servicio, añade:
   - `MONGODB_URI`: tu cadena `mongodb+srv://...` de MongoDB Atlas
   - `ADMIN_PIN`: `2026`
   - `DEMO_MODE`: `true`
3. En **Settings → Networking**, haz clic en **Generate Domain** para obtener tu dominio `https://xxxx.up.railway.app`.

---

## 🔌 Resumen de Endpoints API REST

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/config` | Hora del servidor (`serverTime`), fecha actual, estado `demoMode`, listas cerradas y motor NoSQL. |
| `POST` | `/api/usuarios` | Registra o actualiza usuario validando RUT Módulo 11 y listas cerradas; genera `qr_token` opaco y QR SVG/PNG. |
| `GET` | `/api/usuarios/:id` | Obtiene perfil, QR real y reservas activas por `rut` o `qr_token`. |
| `GET` | `/api/disponibilidad` | Calcula bloques libres/en espera y cupos diarios (`cowork`, `gamer`) para una fecha (`?fecha=YYYY-MM-DD&rut=...`). |
| `POST` | `/api/reservas` | Valida todas las reglas de negocio del espacio y disponibilidad en MongoDB; crea reserva con evento `reserva_creada`. |
| `POST` | `/api/reservas/:id/cancelar` | Cancela en 1 clic (`estado: "cancelada"`), libera el bloque y emite evento Socket.IO. |
| `GET` | `/api/totem/estado` | Lista reservas del bloque actual con RUT enmascarado (`12.345.***-5`) y `deadline_ts` del servidor. |
| `POST` | `/api/checkin` | Confirma asistencia por `qr_token` (cámara) o `rut` (teclado), cambia a `en_uso` y emite por Socket.IO. |
| `POST` | `/api/totem/demo-expirar` | Fuerza en el servidor la expiración (`liberada_no_show`) de una reserva en espera para demostraciones/pitch. |
| `POST` | `/api/demo/reset` | Restaura las colecciones con las semillas ficticias de prueba. |
| `POST` | `/api/admin/login` | Verifica el `ADMIN_PIN` configurado en `.env`. |
| `GET` | `/api/admin/dashboard` | Entrega los 4 KPIs, series de Chart.js y documentos en vivo de las 3 colecciones (requiere header `x-admin-pin`). |
| `POST` | `/api/admin/demo-mode` | Activa o desactiva en caliente el `DEMO_MODE` del temporizador en el servidor (requiere header `x-admin-pin`). |

---

## 🔒 Privacidad y Datos de Prueba
- Todos los usuarios y reservas pre-cargados en `src/services/seed.js` corresponden exclusivamente a **datos ficticios de demostración** (*nunca se utilizan datos reales de vecinos*).
- Los códigos QR de las credenciales contienen únicamente tokens opacos (`prov_qr_...`) y el Tótem de Recepción enmascara los dígitos centrales de cada RUT (`12.345.***-5`).
