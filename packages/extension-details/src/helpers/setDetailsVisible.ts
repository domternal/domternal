/** Synchronize only this accordion, leaving nested accordions untouched. */
export function setDetailsVisible(dom: HTMLElement, openClassName: string, open: boolean): void {
  dom.classList.toggle(openClassName, open);
  dom.querySelector(':scope > button')?.setAttribute('aria-expanded', String(open));
  dom.querySelector(':scope > div > div[data-details-content]')?.toggleAttribute('hidden', !open);
}
