import * as FileSystem from 'expo-file-system/legacy'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { Asset } from 'expo-asset'
import { fileName, reportHTML, toBase64, toCSV, toXLSX } from './exportFiles'
import { whileSystemUI } from './appLock'

// Writes an export to the cache as expensia-<period>.<ext> and opens the share sheet on it.
// expo-sharing's config plugin stays out on purpose: it adds a Share Extension, for receiving
// files, which sharing one out doesn't need.

const TYPES = {
  csv: { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' },
  xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', UTI: 'org.openxmlformats.spreadsheetml.sheet' },
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
}

// Poppins for the report, as the app uses it; the system font if it can't be read
async function reportFonts() {
  try {
    const read = async (mod) => {
      const asset = Asset.fromModule(mod)
      await asset.downloadAsync()
      return FileSystem.readAsStringAsync(asset.localUri ?? asset.uri, { encoding: FileSystem.EncodingType.Base64 })
    }
    const [regular, semibold] = await Promise.all([read(require('../assets/fonts/Poppins-Regular.ttf')), read(require('../assets/fonts/Poppins-SemiBold.ttf'))])
    return { regular, semibold }
  } catch (e) {
    console.log('Export fonts unavailable:', e?.message)
    return null
  }
}

/** Makes the file for `data` (loadExport) in `format` and returns its uri */
export async function writeExport(data, format, t, lang, { generatedOn } = {}) {
  const uri = `${FileSystem.cacheDirectory}${fileName(data.range, format)}`
  await FileSystem.deleteAsync(uri, { idempotent: true })
  if (format === 'csv') {
    await FileSystem.writeAsStringAsync(uri, toCSV(data, t, lang), { encoding: FileSystem.EncodingType.UTF8 })
  } else if (format === 'xlsx') {
    await FileSystem.writeAsStringAsync(uri, toBase64(toXLSX(data, t, lang)), { encoding: FileSystem.EncodingType.Base64 })
  } else {
    const html = reportHTML(data, t, lang, { generatedOn, fonts: await reportFonts() })
    // US Letter; iOS leaves CSS @page margins out, so the margins go here
    const printed = await Print.printToFileAsync({ html, width: 612, height: 792, margins: { top: 36, bottom: 36, left: 32, right: 32 } })
    await FileSystem.moveAsync({ from: printed.uri, to: uri })
  }
  return uri
}

/** Opens the share sheet on a written export. Resolves when it closes. */
export async function shareExport(uri, format, dialogTitle) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable')
  // The share sheet (and what it opens, like Save to Files) must not lock the app mid-action
  await whileSystemUI(() => Sharing.shareAsync(uri, { ...TYPES[format], dialogTitle }))
}
