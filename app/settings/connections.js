import { Redirect } from 'expo-router'
import ConnectionsScreen from '../../screens/ConnectionsScreen'
import { MCP_ENABLED } from '../../constants/features'

// Ajustes > Conexiones (the MCP). With the switch off not even a link reaches it.
export default function Connections() {
  return MCP_ENABLED ? <ConnectionsScreen /> : <Redirect href="/settings" />
}
