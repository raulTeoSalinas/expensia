import { useContext } from 'react'
import { ExpensiaContext } from '../context/expensiaContext'
import { es, en } from '../utils/languages'

export function useTranslation() {
    const { user } = useContext(ExpensiaContext)
    return user?.language === 'en' ? en : es
}

/** 'en' | 'es' — the user's language, for picking localized fields (nameEN/nameES, locales). */
export function useLanguage() {
    const { user } = useContext(ExpensiaContext)
    return user?.language === 'en' ? 'en' : 'es'
}
