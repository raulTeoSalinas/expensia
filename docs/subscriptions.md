# Expensia Pro (suscripción)

Sync, ExpensAI y MCP son de pago. Se cobra con StoreKit 2 (`expo-iap`), sin intermediarios.
Lo que se bloquea lo decide siempre el servidor; la app solo muestra el plan y lo vende.

## Productos

| Producto | Precio | Periodo | Prueba |
|---|---|---|---|
| `expensia_pro_monthly` | $69 MXN | 1 mes | 7 días gratis (oferta de introducción) |
| `expensia_pro_annual` | $549 MXN | 1 año | 7 días gratis (oferta de introducción) |

Los dos van en el mismo grupo de suscripción, así la prueba se usa una sola vez por Apple ID.
La app muestra los precios que da StoreKit (`displayPrice`), nunca escritos a mano, y el ahorro
del plan anual se calcula con esos precios.

## Flujo

1. **Paywall** (`app/paywall`, `screens/PaywallScreen`): se abre desde Ajustes > Expensia Pro >
   Tu plan, o cuando el
   servidor responde 402 `SUBSCRIPTION_REQUIRED` a una función de IA. Sin sesión, el botón abre
   primero el modal `app/auth` y la compra sigue al cerrarse.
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
   plano. El encabezado `X-Credits-Remaining` de las rutas de IA actualiza los créditos.

## Errores del servidor

- 402 `SUBSCRIPTION_REQUIRED` en IA: abre el paywall. En el chat, el mensaje vuelve al campo de
  texto para mandarlo después.
- 402 `CREDITS_EXHAUSTED`: avisa cuándo se renuevan (`resetsAt`).
- 402 en la sync: la sync se pausa sin marcar filas como fallidas; todo queda en el teléfono.
  Un aviso discreto (un toast por arranque y el estado en la tarjeta de Ajustes) lo explica.
  La sync sigue sola cuando una petición de datos vuelve a pasar.
- `enforced: false`: el servidor todavía no bloquea; la app no muestra el paywall por su cuenta.
- Créditos en Ajustes y en el paywall: solo con `enforced: true` y `credits.limit > 0`
  (`showCredits`). Sin plan el límite es 0, y mientras no se aplica no limitan nada.

## Textos

La sección de Ajustes se llama **Expensia Pro** (filas Tu plan, Gestionar suscripción y Restaurar
compras), igual que la landing: "Ajustes > Expensia Pro > Gestionar suscripción". La letra
pequeña del paywall usa esa misma ruta.

## Probar

- **Mock (simulador, sin backend):** `EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=1` en un build de
  desarrollo. Hace de API (`/me`, `/apple/verify`) y de App Store (productos, compra, Ask to Buy,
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
