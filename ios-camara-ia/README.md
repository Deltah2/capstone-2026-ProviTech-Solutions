# ProviTechCam — App Nativa iOS (Cámara IA · Apple Vision)

Aplicación iOS independiente para el **Sensor de Aforo IA de Hub Providencia** (Municipalidad de Providencia · Universidad Mayor Capstone 2026).

## Qué hace diferente a esta App nativa
- **Apple Vision en el Neural Engine (30 FPS nativos):**
  - `VNDetectHumanBodyPoseRequest`: solo cuenta **Personas reales** cuando confirma anatomía de cabeza/cuello y hombros/torso (**nunca cuenta una mano como persona**).
  - `VNDetectHumanHandPoseRequest`: detecta **Manos** explícitamente y las etiqueta en celeste como `Mano (ignorada)` sin sumarlas al aforo.
  - `VNGenerateObjectnessBasedSaliencyImageRequest` + `VNClassifyImageRequest`: detecta y etiqueta **Objetos** fuera de personas/manos en ámbar (`Objeto: celular / botella / taza / notebook...`) sin contarlos.
- **Streaming HD binario por WebSocket nativo (`/ws/camara`):**
  - Transmite en **720p HD** o **540p Fluido** (12–16 FPS) directo al Panel Admin de escritorio (`/admin`).
- **Cumplimiento Ley 21.719:**
  - 3 modos seleccionables en vivo: `Video HD`, `Blur 21.719` (difuminado GPU) y `Solo Mapa` (siluetas anónimas).
  - **0% grabación** en el teléfono ni en la base de datos.

## Cómo instalarla en tu iPhone (3 minutos)
1. Conecta tu **iPhone SE 2** por cable USB al Mac y desbloquéalo (toca *Confiar en esta computadora*).
2. Abre el proyecto en Xcode:
   ```bash
   open ios-camara-ia/ProviTechCam.xcodeproj
   ```
3. En Xcode, haz clic en el proyecto **ProviTechCam** (barra izquierda) → pestaña **Signing & Capabilities** → en **Team** selecciona tu cuenta de Apple ID (*Personal Team*) y cambia el *Bundle Identifier* si te pide uno único (por ejemplo `cl.provitech.ProviTechCam.luckas`).
4. Arriba selecciona tu **iPhone SE** como destino y presiona **▶ Run** (`⌘R`).
   - La primera vez en el iPhone: ve a **Configuración → General → VPN y gestión de dispositivos** y confía en tu perfil de desarrollador.
   - Si iOS te pide activar **Modo Desarrollador**: **Configuración → Privacidad y seguridad → Modo de desarrollador**.
5. Abre la app en el iPhone y toca **`Transmitir HD`**. Abre `/admin` en el escritorio para ver el streaming HD en vivo.
