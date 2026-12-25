import 'intl-tel-input/styles';

class ContactPhoneField extends HTMLElement {
  #cleanup?: () => void;
  #observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    this.#observer.disconnect();
    void this.#enhance();
  }, { rootMargin: '480px 0px' });

  connectedCallback() {
    this.#observer.observe(this);
  }

  disconnectedCallback() {
    this.#observer.disconnect();
    this.#cleanup?.();
    this.#cleanup = undefined;
  }

  async #enhance() {
    const library = await import('intl-tel-input/intlTelInputWithUtils').catch(() => undefined);
    const input = this.querySelector<HTMLInputElement>('input[type="tel"]');
    if (!library || !input || !this.isConnected || this.#cleanup) return;

    const picker = library.default(input, {
      initialCountry: 'ph',
      separateDialCode: true,
      formatAsYouType: false,
      strictMode: false,
      allowNumberExtensions: true,
      allowedNumberTypes: null,
      uiTranslations: { selectedCountryAriaLabel: '${dialCode} ${countryName}, change country code' },
      fullscreenParent: this,
    });

    const controller = new AbortController();
    const options = { signal: controller.signal };
    const validate = () => {
      const value = input.value.trim();
      if (!value || input.validity.patternMismatch) {
        input.setCustomValidity('');
      } else if (!picker.getSelectedCountry() && !value.startsWith('+')) {
        input.setCustomValidity('Choose a country code or include it in your phone number.');
      } else {
        input.setCustomValidity(picker.isValidNumber() ? '' : 'Enter a valid phone number for the selected country code.');
      }
    };

    input.addEventListener('input', validate, options);
    input.addEventListener('change', validate, options);
    input.addEventListener('countrychange', validate, options);
    input.form?.addEventListener('reset', () => input.setCustomValidity(''), options);
    input.form?.addEventListener('formdata', ({ formData }) => {
      if (input.value.trim() && input.validity.valid) {
        formData.set(input.name, picker.getNumber('INTERNATIONAL'));
      }
    }, options);
    validate();

    this.#cleanup = () => {
      controller.abort();
      picker.destroy();
    };
  }
}

customElements.define('contact-phone-field', ContactPhoneField);
