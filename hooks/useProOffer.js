import { useQuery } from '@tanstack/react-query'
import { useSubscription } from '@context/subscriptionContext'
import { PRODUCTS } from '../services/subscriptionService'
import { introOfferEligible, loadProducts } from '../services/store'

/**
 * The two plans as StoreKit sells them, and whether this Apple ID can still take the free trial.
 * `trialDaysOf(product)`: the product's free days for this Apple ID (0 when it can't take them),
 * from the product's introductory offer, never written by hand.
 */
export default function useProOffer() {
  const { canBuy } = useSubscription()
  const products = useQuery({ queryKey: ['storeProducts'], queryFn: loadProducts, enabled: canBuy, staleTime: 10 * 60_000, retry: 1 })
  const monthly = products.data?.find((p) => p.id === PRODUCTS.monthly)
  const annual = products.data?.find((p) => p.id === PRODUCTS.annual)
  const groupId = (annual ?? monthly)?.groupId
  const eligibility = useQuery({ queryKey: ['introEligible', groupId], queryFn: () => introOfferEligible(groupId), enabled: !!groupId })
  const eligible = eligibility.data === true
  const trialDaysOf = (product) => (eligible && product?.trialDays ? product.trialDays : 0)
  return {
    canBuy,
    products,
    monthly,
    annual,
    eligible,
    trialDaysOf,
    // The free days the default plan (yearly) offers, for buttons that lead to the paywall
    trialDays: trialDaysOf(annual ?? monthly),
  }
}
