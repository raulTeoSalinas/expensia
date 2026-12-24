// Switches for work that is in the app before it is ready to ship. Each one is read from here only.

/**
 * Expensia in Claude and ChatGPT (the MCP): Ajustes > Conexiones, its Pro sheet and paywall line,
 * the "Nuevo" card on Resumen and in the empty chat, and the low-credits notice. Off: none of it
 * shows anywhere and the paywall reads as before.
 *
 * Off until expensia-api serves /api/mcp. To try it, start Metro with EXPO_PUBLIC_MCP=1
 * (any build; the value is read when the bundle is built).
 */
export const MCP_ENABLED = process.env.EXPO_PUBLIC_MCP === '1'

/**
 * Where Conexiones gets its data: simulated on the phone (services/mcpConnections.js) until the
 * API has the three routes, then false. With the mock, EXPO_PUBLIC_MCP_MOCK=connected starts with
 * two connections (the default starts with none), and EXPO_PUBLIC_MCP_MOCK_CODE_SECONDS makes the
 * connect code expire sooner than the API's 10 minutes.
 */
export const MCP_MOCK = true
