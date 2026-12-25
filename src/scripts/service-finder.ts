export class ServiceFinder extends HTMLElement {
  connectedCallback() {
    const select = this.querySelector('select');
    const link = this.querySelector('a');
    if (!select || !link) return;
    const update = () => {
      const option = select.selectedOptions[0];
      if (!option) return;
      link.href = option.value;
      link.textContent = option.dataset.serviceLabel || option.text;
    };
    select.onchange = update;
    update();
  }
}

if (!customElements.get('dalayon-service-finder')) {
  customElements.define('dalayon-service-finder', ServiceFinder);
}
