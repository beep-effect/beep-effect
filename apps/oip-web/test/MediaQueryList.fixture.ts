import { constVoid } from "effect/Function"

export const makeMediaQueryList = ({ media, matches }: Pick<MediaQueryList, "media" | "matches">): MediaQueryList => {
  const events = new EventTarget()
  const list = {
    media,
    matches,
    onchange: null,
    addListener: constVoid,
    removeListener: constVoid,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events)
  }
  return list
}
