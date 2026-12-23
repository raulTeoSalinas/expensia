import { Easing, Keyframe, withDelay, withSpring, withTiming } from 'react-native-reanimated'

// The paywall's motion: it opens rarely, so it can afford an entrance and a few loops. Everything
// is transform and opacity on the UI thread; with Reduce Motion every builder returns undefined
// and each component draws its final frame.

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1)
// The same curves as plain functions, for worklets that ease a value by hand
export const easeOutFn = Easing.bezierFn(0.23, 1, 0.32, 1)
export const easeInOutFn = Easing.bezierFn(0.77, 0, 0.175, 1)

// When each part of the screen comes in (ms), top to bottom: the demo, the title word by word,
// the benefits, the plans and the button, about a second in all
export const ENTRANCE = {
  demo: 0,
  title: 140,
  word: 55,
  benefits: 380,
  benefitStep: 60,
  plans: 720,
  cta: 860,
  timeline: 920,
}

/** Fades in while rising a few points */
export const rise = (reduce, delay, distance = 10, duration = 360) =>
  reduce
    ? undefined
    : new Keyframe({
        0: { opacity: 0, transform: [{ translateY: distance }] },
        100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
      })
        .delay(delay)
        .duration(duration)

/** A spring pop for small icons: from 60% with a short overshoot */
export const pop = (reduce, delay) =>
  reduce
    ? undefined
    : () => {
        'worklet'
        return {
          initialValues: { opacity: 0, transform: [{ scale: 0.6 }] },
          animations: {
            opacity: withDelay(delay, withTiming(1, { duration: 160 })),
            transform: [
              {
                scale: withDelay(delay, withSpring(1, { duration: 520, dampingRatio: 0.5 })),
              },
            ],
          },
        }
      }
