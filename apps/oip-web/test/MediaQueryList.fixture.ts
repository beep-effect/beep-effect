export class MediaQueryListFixture extends EventTarget implements MediaQueryList {
  readonly media: string
  readonly matches: boolean
  onchange = null

  constructor(media: string, matches: boolean) {
    super()
    this.media = media
    this.matches = matches
  }

  addListener(): void {}
  removeListener(): void {}
}
