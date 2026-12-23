# Expensia Pro (suscripción)

Sync, ExpensAI y MCP son de pago. Se cobra con StoreKit 2 (`expo-iap`), sin intermediarios.
Lo que se bloquea lo decide siempre el servidor; la app solo muestra el plan y lo vende.

## Productos

| Producto | Nombre (es-MX / en-US) | Precio | Periodo | Nivel | Prueba |
|---|---|---|---|---|---|
| `expensia_pro_annual` | Expensia Pro anual / Expensia Pro Annual | $549 MXN | 1 año | 1 | 2 semanas gratis (oferta de introducción) |
| `expensia_pro_monthly` | Expensia Pro mensual / Expensia Pro Monthly | $69 MXN | 1 mes | 2 | 2 semanas gratis (oferta de introducción) |

Los dos van en el grupo "Expensia Pro" (id 22744708) de App Store Connect, así la prueba se usa
una sola vez por Apple ID. El Apple ID de la app es 6763951338. `storekit/Expensia.storekit`
copia estos datos para probar en Xcode; si cambian en App Store Connect, hay que cambiarlo igual.
La app muestra los precios que da StoreKit (`displayPrice`), nunca escritos a mano, y el ahorro
del plan anual se calcula con esos precios.

## Flujo

1. **Paywall** (`app/paywall?source=…`, `screens/PaywallScreen`). `source` es `onboarding`,
   `voice`, `photo`, `pdf`, `chat`, `sync` o `settings` y cambia el título y el orden de los
   beneficios (el de esa función va primero). Dos planes, el anual preseleccionado; el precio que
   se cobra es el grande y el equivalente mensual va abajo con "Ahorra N%". La línea de tiempo de
   la prueba (Hoy / Día N−5 / Día N) solo sale si StoreKit dice que la cuenta puede usarla, y el
   botón dice "Empezar mis 14 días gratis" o "Suscribirme". Entre los beneficios van los créditos
   de IA al mes (segundo en voz, foto y PDF; primero en chat), una línea cada uno y sin subtítulo.
   Con prueba, "Hoy" en la línea de tiempo dice los créditos gratis de la prueba. Si no cabe (iPhone
   SE, mini), el contenido se desplaza y el botón y la letra pequeña quedan fijos abajo. Sin
   sesión, el botón abre primero el
   modal `app/auth` y la compra sigue al cerrarse. Al comprar abre "Ya eres Pro".
   - **Onboarding:** último paso, después del recordatorio y de Apple Pay (`app/pro-offer`). Solo
     si `GET /api/subscriptions/config` (público, sin sesión) dice `enforced: true`; la X lleva al
     Resumen.
   - **Hojas por función** (`app/pro?source=…`, `screens/ProSheetScreen`): voz, foto, PDF, chat y
     sync. Muestran un ejemplo y llevan al paywall con esa `source`. Se abren con un 402
     `SUBSCRIPTION_REQUIRED` y, con `enforced: true` y sin plan, antes de llamar al servidor
     (`gate(source)` de `useSubscription`): sin pedir el micrófono ni subir nada. Con `enforced:
     false` nunca.
   - Desde Ajustes > Expensia Pro > Tu plan se abre directo el paywall (`source=settings`).
2. **Compra:** `requestPurchase` con `appAccountToken = id de la cuenta` (UUID). Sin una cuenta
   con id válido no se compra: el servidor rechaza una compra sin ese token.
3. **Verificación:** la transacción firmada (JWS) va a `POST /api/subscriptions/apple/verify`.
   Solo cuando el servidor responde bien se llama a `finishTransaction`. Si falla por red o un
   5xx, la transacción queda sin terminar y StoreKit la entrega otra vez al abrir la app.
   - 409 `TRANSACTION_OTHER_ACCOUNT`: esa suscripción de Apple ya es de otra cuenta. Se termina
     la transacción (ya está entregada a esa cuenta) y se avisa.
   - 403 `APP_ACCOUNT_TOKEN_MISMATCH`: se compró para otra cuenta de Expensia (u otra cuenta usa
     este iPhone), o sin token (un código de oferta canjeado en el App Store). No se termina, para
     que llegue a esa cuenta cuando entre en este iPhone. Desde el paywall o Restaurar se avisa
     como el 409; desde el listener no se muestra nada. Se guarda su id con la cuenta que tenía la
     sesión (`services/heldTransactions`, en AsyncStorage) y no se vuelve a mandar mientras siga
     esa misma cuenta.
   - **Al iniciar sesión otra cuenta** (o si la sesión no estaba lista al abrir la app), las
     transacciones sin terminar (`getPendingTransactionsIOS`) se mandan otra vez sin esperar a
     reabrir la app: StoreKit solo las entrega solas al arrancar.
   - 503 `SUBSCRIPTIONS_NOT_CONFIGURED` y `VERIFICATION_UNAVAILABLE`: como cualquier 5xx, la compra
     queda sin terminar y se avisa "Tu compra está a salvo"; se reintenta al abrir la app.
   - 400 `INVALID_TRANSACTION` y `UNKNOWN_PRODUCT`: error ("No se pudo completar la compra"). La
     transacción tampoco se termina, por si el servidor se equivocó.
4. **Transacciones con la app abierta** (`context/subscriptionContext`): un listener para toda la
   app recibe renovaciones, Ask to Buy aprobado después y transacciones sin terminar.
5. **Estado:** `GET /api/subscriptions/me` con React Query, al abrir la app y al volver a primer
   plano. El encabezado `X-Credits-Remaining` de las rutas de IA actualiza los créditos. La
   verificación manda también `locale` (`es`/`en`) para el idioma de los correos.
6. **Ya eres Pro** (`app/pro-welcome`, `screens/ProWelcomeScreen`): créditos de `/me`, tres
   atajos (dictar, importar un estado de cuenta, sync) y, en prueba, la fecha del aviso.
7. **Aviso de la prueba** (`utils/trialReminder`): una notificación local 5 días antes del fin de
   la prueba, a las 10:00. Se reprograma cuando cambian el estado, el fin o `willRenew`, y se
   cancela si la prueba ya no se renueva o se acaba. El permiso se pide en "Ya eres Pro" con un
   botón que explica para qué es; nunca solo.
8. **Medidor de créditos** (`components/CreditMeter`): solo con `enforced: true` y Pro. En el chat
   y en ExpensIA (voz, recibo, banco): "N créditos de L · se renuevan el {fecha}". Al tocarlo
   muestra lo que cuesta cada cosa (`credits.costs` de `/config`). Avisa con calma al 10% o menos y en cero, y
   se esconde mientras algo se procesa o con el teclado abierto. En la prueba dice "de N en tu
   prueba · luego 300 al mes".
9. **Cuántos créditos:** lo que la cuenta tiene ahora siempre sale de `/me` (`credits.limit`). Lo
   que trae cada plan y lo que cuesta cada llamada salen de `credits` de `/config` (`{ trial, pro,
   costs: { voice, photo, pdfPage, chat } }`, de `CREDIT_LIMITS` y `CREDIT_COSTS` del servidor).
   Mientras carga o si falla, de `PLAN_CREDITS` en `services/subscriptionService`: ningún otro
   lugar escribe esos números. No incluye la bolsa de Sandbox (50 al mes, para TestFlight y App
   Review): esa solo llega en `/me`.

## Errores del servidor

- 402 `SUBSCRIPTION_REQUIRED` en IA: abre la hoja de esa función (o el paywall). En el chat, el
  mensaje vuelve al campo de texto para mandarlo después.
- 402 `CREDITS_EXHAUSTED`: avisa cuándo se renuevan (`resetsAt`).
- 402 en la sync: la sync se pausa sin marcar filas como fallidas; todo queda en el teléfono.
  Un aviso discreto (un toast por arranque y el estado en la tarjeta de Ajustes) lo explica; los
  dos abren la hoja de sync.
  La sync sigue sola cuando una petición de datos vuelve a pasar.
- `enforced: false`: el servidor todavía no bloquea; la app no vende nada por su cuenta (ni el
  paso del onboarding, ni las hojas, ni el medidor).
- Créditos en Ajustes y en el paywall: solo con `enforced: true` y `credits.limit > 0`
  (`showCredits`). Sin plan el límite es 0, y mientras no se aplica no limitan nada.

## Textos

La sección de Ajustes se llama **Expensia Pro** (filas Tu plan, Gestionar suscripción y Restaurar
compras), igual que la landing y los correos: "Ajustes > Expensia Pro > Gestionar suscripción".
La letra pequeña del paywall es corta: "…cancela al menos 24 h antes desde Ajustes".

## Probar

- **Mock (simulador, sin backend):** `EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=1` en un build de
  desarrollo. Hace de API (`/config`, `/me`, `/apple/verify`) y de App Store (productos, compra, Ask to Buy,
  restaurar, transacciones sin terminar). Ver `.env.example` para forzar los 402.
  Sus transacciones son falsas: el API real las rechaza.
- **Contra el API real con compras falsas:** `EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=store` hace solo de
  App Store; `/me`, los 402, `X-Credits-Remaining` y `/apple/verify` van al API de
  `EXPO_PUBLIC_API_URL`. Sirve con un expensia-api local cuyo verificador de Apple se cambia por
  uno de prueba que acepte los JWS del mock (`mock.` + JSON en base64 con los campos de Apple). Con
  ese verificador fallando a propósito se prueban los 503 y el 400, y con `enforceSubscription`
  en true, los 402. Nunca contra producción.
- **Xcode con StoreKit local:** `storekit/Expensia.storekit` tiene los dos productos. En Xcode:
  Product > Scheme > Edit Scheme > Run > Options > StoreKit Configuration. Ojo: esas
  transacciones no las firma Apple, así que el backend no las acepta; sirven para la interfaz.
- **De punta a punta:** sandbox en un dispositivo real, con los productos creados en App Store
  Connect y una cuenta de sandbox.
