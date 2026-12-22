# Iniciar sesión con Apple y Google

Lo que se configuró en Apple, Google y Dokploy para el inicio de sesión de Expensia: dónde está cada cosa, cómo se llama y a qué variable va.

Aquí no hay secretos: la llave privada de Apple no se copia en este archivo. Los client IDs y los Key IDs son públicos.

Configurado el 2026-12-21.

## Resumen

| Qué | Valor | Dónde se usa |
| --- | --- | --- |
| Bundle ID | `com.raul-salinas.expensia` | App, Apple y Google |
| Apple Team ID | `8XHRNJD56J` | `APPLE_TEAM_ID`; también en el client de Google |
| Apple Key ID | `67GS4P4256` | `APPLE_KEY_ID` |
| Llave privada de Apple | `AuthKey_67GS4P4256.p8` | `APPLE_PRIVATE_KEY` (solo en Dokploy) |
| Proyecto de Google Cloud | `expensia-518503` ("Expensia") | Consola de Google Cloud |
| Google iOS client ID | `9747848181-44eahtrt2airm78q8s8o5ejnhmo6778a.apps.googleusercontent.com` | `GOOGLE_CLIENT_IDS` (API) y `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` (app) |

## Apple

**Cuenta:** Apple Developer del equipo "E-MEXICO COMERCIO INTELIGENTE SAPI DE CV" (Team ID `8XHRNJD56J`). Se abre en el perfil de Chrome de Appetite, el único perfil que se usa para Apple.

### App ID

- **Dónde:** Certificates, Identifiers & Profiles → Identifiers.
- **Nombre:** `lesnoyexpensia 4171ac8bd9f3ecea81b34158457c9a2a`. Lo creó EAS.
- **Identificador:** `com.raul-salinas.expensia`.
- **Capacidad agregada:** Sign In with Apple, como "Enable as a primary App ID".
- **Notificaciones de servidor a servidor:** no tiene endpoint.
- **Efecto:** al agregar la capacidad se invalidaron los perfiles de aprovisionamiento que había. EAS los vuelve a generar en el siguiente build.

### Llave para el backend

- **Dónde:** Certificates, Identifiers & Profiles → Keys.
- **Nombre:** `Expensia Sign in with Apple`.
- **Key ID:** `67GS4P4256`.
- **Servicio:** Sign in with Apple, con App ID principal `com.raul-salinas.expensia`.
- **Archivo:** `AuthKey_67GS4P4256.p8`. Apple solo deja bajarlo una vez. Se bajó a `~/Downloads`: guárdalo en el gestor de contraseñas y bórralo de Descargas.
- **Para qué sirve:** el API cambia el `authorizationCode` por un refresh token y lo revoca cuando alguien borra su cuenta. Para iniciar sesión basta con `APPLE_AUDIENCES`.
- **Si se pierde:** se crea otra llave en Keys y se cambian `APPLE_KEY_ID` y `APPLE_PRIVATE_KEY`. Después hay que revocar la vieja.

### Correos al relay privado de Apple

- **Dónde:** Certificates, Identifiers & Profiles → Services → Sign in with Apple for Email Communication.
- **Registrado el 2026-12-21:**
  - Dominios: `expensia.org` y `send.expensia.org`.
  - Correo: `no-reply@expensia.org`.
  - Los tres con estado SPF.
- **Por qué:** quien entra con Apple y oculta su correo queda con una dirección `…@privaterelay.appleid.com`. Apple solo reenvía a la bandeja real los correos de remitentes registrados aquí; los demás los rebota.
- **Correo saliente:** sale por Resend.
  - `MAIL_FROM` es `no-reply@expensia.org`.
  - El return-path es `send.expensia.org`, con SPF de Resend.
  - La firma DKIM es `resend._domainkey.expensia.org`.
  - Si se cambia de proveedor o de remitente, hay que registrar el nuevo aquí.
- **Si el usuario desactiva el relay** desde su Apple ID, ya no le llegan los correos. No se puede hacer nada desde Expensia.

### Llave de APNs

- EAS la creó el 2026-12-21 para el build de desarrollo y está asignada al proyecto `@lesnoy/expensia`. Se ve con `eas credentials`.

### Pendiente en Apple

- **Services ID:** solo hará falta si algún día hay inicio de sesión con Apple en la web. Su identificador se agregaría a `APPLE_AUDIENCES`, separado por coma.

## Google

**Cuenta:** `lesnoydj@gmail.com`, en el perfil personal de Chrome. Google Cloud exige verificación en 2 pasos; ya está activada.

### Proyecto

- **Nombre:** `Expensia`.
- **ID:** `expensia-518503`.
- **Organización:** ninguna.

### Google Auth Platform (pantalla de consentimiento)

- **Nombre de la app:** `Expensia`.
- **Correo de asistencia:** `lesnoydj@gmail.com`.
- **Público:** usuarios externos.
- **Contacto del desarrollador:** `lesnoydj@gmail.com`.
- **Términos:** se aceptó la Política de Datos del Usuario de los Servicios de las APIs de Google.
- **Estado de publicación:** **En producción** desde el 2026-12-21. Ver "Publicación de la app de OAuth".
- **Logotipo:** no tiene. Si se sube uno, Google pide verificar la app, así que conviene no subirlo mientras no haga falta.

### Client de OAuth

- **Nombre:** `Expensia iOS`.
- **Tipo:** iOS.
- **ID del paquete:** `com.raul-salinas.expensia`.
- **ID de equipo:** `8XHRNJD56J`.
- **ID de App Store:** vacío. Se puede agregar cuando se tenga.
- **Firebase App Check:** desactivado.
- **Client ID:** `9747848181-44eahtrt2airm78q8s8o5ejnhmo6778a.apps.googleusercontent.com`.
- **Client secret:** ninguno. Un client de iOS no tiene secret.

### Publicación de la app de OAuth

Publicada el 2026-12-21: el estado es **En producción**, así que cualquier cuenta de Google puede entrar, no solo los usuarios de prueba.

En Información de la marca quedó:

- **Página principal:** `https://expensia.org`.
- **Política de privacidad:** `https://expensia.org/privacy`.
- **Términos del servicio:** `https://expensia.org/terms`.
- **Dominio autorizado:** `expensia.org`.

Las páginas son la landing `expensia-web`: el repo `raulTeoSalinas/expensia-web`, la app `expensia-web` del proyecto `expensia` en Dokploy y un registro A de `expensia.org` en Cloudflare, con proxy.

Con los permisos que usa la app (`openid`, `email`, `profile`) no hace falta pasar por la verificación de Google, siempre que no se suba un logotipo. El Centro de verificación lo confirma: no se requiere la verificación.

**Marca sin verificar:** mientras no se verifique, la pantalla de consentimiento no muestra la información de la marca (Google lo indica en el Centro de verificación). Verificarla es opcional: pide verificar `expensia.org` en Search Console y enviar la marca a revisión. No es necesario para que el inicio de sesión funcione.

### Pendiente en App Store Connect: con el build de login

La versión 1.0.3, ya publicada, no deja cambiar el URL de privacidad ni el de soporte. Se cambian en la versión que lleve el inicio de sesión con Apple y Google:

- **URL de la política de privacidad** (App Privacy): de la página de TermsFeed a `https://expensia.org/privacy`.
- **URL de soporte** (página de la versión): de `https://raul-salinas.dev/expensia` a `https://expensia.org/support`.
- **Etiqueta de privacidad** (App Privacy → Data Types): hoy dice "Data Not Collected", y con el login ya no es cierto. Se guardan nombre, correo y datos financieros, y se envían a OpenAI fotos, PDFs y audio. Hay que llenarla según `https://expensia.org/privacy` antes de enviar a revisión.

## Dokploy (API)

- **Panel:** `https://dokploy.raul-salinas.dev`.
- **Servicio:** proyecto `expensia`, entorno `production`, aplicación `expensia-api`, pestaña Environment.
- **Al guardar:** las variables se guardaron sin redesplegar. Entran en vigor en el siguiente despliegue, que ocurrirá al mezclar el PR del API.

| Variable | Valor |
| --- | --- |
| `ALLOW_REGISTER` | `true`. Antes estaba en `false` y bloqueaba crear cuentas con correo, Apple y Google. |
| `APPLE_AUDIENCES` | `com.raul-salinas.expensia` |
| `APPLE_TEAM_ID` | `8XHRNJD56J` |
| `APPLE_KEY_ID` | `67GS4P4256` |
| `APPLE_PRIVATE_KEY` | El contenido del `.p8` en una sola línea, con `\n` literales y sin comillas. El API convierte los `\n` en saltos de línea. |
| `GOOGLE_CLIENT_IDS` | `9747848181-44eahtrt2airm78q8s8o5ejnhmo6778a.apps.googleusercontent.com`. Si hay más clients (web, Android), se separan con coma. |

Para pasar el `.p8` a una sola línea en el portapapeles:

```bash
awk 'NF{printf "%s\\n",$0}' AuthKey_67GS4P4256.p8 | pbcopy
```

## App

- **Variable:** `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.
- **Dónde está:** en `eas.json`, en el `env` de los perfiles `development`, `simulator` y `production`, y en `.env` para los builds locales.
- **Qué hace con ella `app.config.js`:**
  - registra el client ID invertido (`com.googleusercontent.apps.9747848181-44eahtrt2airm78q8s8o5ejnhmo6778a`) como URL scheme;
  - lo agrega a `LSApplicationQueriesSchemes`;
  - activa el plugin de `@react-native-google-signin/google-signin`.
- **Sin la variable:** la app compila igual que antes y oculta el botón de Google.
- **Cuándo aplica:** solo en un binario nuevo. Un cambio de JS no agrega el URL scheme, y un binario sin él tampoco muestra el botón.
- **Apple:** el botón no necesita variables en la app. Basta con la capacidad Sign In with Apple en el App ID y `"usesAppleSignIn": true` en `app.json`, que, junto con el plugin `expo-apple-authentication`, agrega el entitlement.
- **Comprobar:** `npx expo config --type public` muestra el plugin de Google con el `iosUrlScheme` de arriba.
