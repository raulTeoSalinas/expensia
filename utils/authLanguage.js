// Before onboarding there is no local user to read the language from, so the welcome screen
// records the one it shows when it opens sign-in. The sign-in screens use it, and so does the
// local user created for a session that starts there (context/expensiaContext).
let welcomeLanguage = null

export const setAuthLanguage = (language) => {
  welcomeLanguage = language === 'en' || language === 'es' ? language : null
}

export const getAuthLanguage = () => welcomeLanguage

// The name typed on the welcome screen, if any: a new account made from there starts the
// onboarding with it (and the sign-up form shows it).
let welcomeName = null

export const setAuthName = (name) => {
  welcomeName = typeof name === 'string' && name.trim() ? name.trim() : null
}

export const getAuthName = () => welcomeName
