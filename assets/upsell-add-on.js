(() => {
  if (window.__CHS_UPSELL_ADDON_SCRIPT_LOADED__) return;
  window.__CHS_UPSELL_ADDON_SCRIPT_LOADED__ = true;

  class CHSUpsellAddOn extends HTMLElement {
    constructor() {
      super();
      this.onClick = this.onClick.bind(this);
      this.onChange = this.onChange.bind(this);
    }

    connectedCallback() {
      this.removeEventListener('click', this.onClick);
      this.removeEventListener('change', this.onChange);

      this.addEventListener('click', this.onClick);
      this.addEventListener('change', this.onChange);

      this.syncAllSelectedVariantInputs();
      this.syncCheckboxesFromCart();
    }

    disconnectedCallback() {
      this.removeEventListener('click', this.onClick);
      this.removeEventListener('change', this.onChange);
    }

    onClick(event) {
      if (event.target.closest('.variant-select, .variant-select-wrapper, .select')) return;

      const item = event.target.closest('.option-item[data-product-id]');
      if (!item || !this.contains(item)) return;
      if (item.dataset.busy === 'true') return;

      const checkbox = item.querySelector('.option-checkbox');
      if (!checkbox) return;

      event.preventDefault();
      event.stopPropagation();

      checkbox.checked = !checkbox.checked;
      this.updateItemVisualState(item);

      if (checkbox.checked) {
        this.addUpsellToCart(item, checkbox);
      } else {
        this.removeUpsellFromCart(item, checkbox);
      }
    }

    onChange(event) {
      const variantSelect = event.target.closest('.variant-select');
      if (!variantSelect) return;

      const item = variantSelect.closest('.option-item[data-product-id]');
      if (!item) return;

      this.updateVariantVisuals(variantSelect);
      this.ensureHiddenVariantInput(item);

      const checkbox = item.querySelector('.option-checkbox');
      if (checkbox && checkbox.checked) {
        checkbox.checked = false;
        this.updateItemVisualState(item);
        this.removeUpsellFromCart(item, checkbox);
      }
    }

    getVariantIdFromItem(item) {
      if (!item) return null;

      const select = item.querySelector('.variant-select');
      if (select && select.value) return Number(select.value);

      const hiddenInput = item.querySelector('.selected-variant-id');
      if (hiddenInput && hiddenInput.value) return Number(hiddenInput.value);

      return null;
    }

    ensureHiddenVariantInput(item) {
      if (!item) return null;

      let hiddenInput = item.querySelector('.selected-variant-id');

      if (!hiddenInput) {
        hiddenInput = document.createElement('input');
        hiddenInput.type = 'hidden';
        hiddenInput.className = 'selected-variant-id';
        item.appendChild(hiddenInput);
      }

      const select = item.querySelector('.variant-select');
      if (select && select.value) {
        hiddenInput.value = select.value;
      }

      return hiddenInput;
    }

    syncAllSelectedVariantInputs() {
      this.querySelectorAll('.option-item[data-product-id]').forEach((item) => {
        this.ensureHiddenVariantInput(item);
      });
    }

    updateItemVisualState(item) {
      const checkbox = item.querySelector('.option-checkbox');
      if (!checkbox) return;

      item.classList.toggle('is-selected', checkbox.checked);
    }

    updateVariantVisuals(select) {
      const item = select.closest('.option-item[data-product-id]');
      if (!item) return;

      const selectedOption = select.options[select.selectedIndex];
      if (!selectedOption) return;

      const priceWrap = item.querySelector('.option-price');

      if (priceWrap) {
        const price = selectedOption.dataset.price;
        const comparePrice = selectedOption.dataset.comparePrice;

        if (price) {
          const moneyFormat =
            window.theme?.moneyFormat ||
            window.Shopify?.money_format ||
            '${{amount}}';

          const money = Shopify.formatMoney(price, moneyFormat);

          if (comparePrice && Number(comparePrice) > Number(price)) {
            const compareMoney = Shopify.formatMoney(comparePrice, moneyFormat);
            priceWrap.innerHTML = `<span class="price-current price-item price-item--sale price-item--last">${money}</span><s class="price-compare price--on-sale price-item--regular">${compareMoney}</s>`;
          } else {
            priceWrap.innerHTML = `<span class="price-current price-item price-item--regular">${money}</span>`;
          }
        }
      }

      const hiddenInput = this.ensureHiddenVariantInput(item);
      if (hiddenInput) hiddenInput.value = select.value;

      const imagesJson = item.querySelector('.variant-images-json');
      const imageTarget = item.querySelector('.option-image img, .option-image .variant-image');

      if (imagesJson && imageTarget) {
        try {
          const raw = imagesJson.textContent.trim();
          const imagesMap = raw ? JSON.parse(raw) : {};
          const variantImage = imagesMap[select.value];

          if (variantImage && variantImage.url) {
            imageTarget.src = variantImage.url;
            imageTarget.alt = variantImage.alt || '';
          }
        } catch (error) {
          console.warn('Variant image map parse failed:', error);
        }
      }
    }

    async fetchCart() {
      const response = await fetch(`${window.Shopify.routes.root}cart.js`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin'
      });

      if (!response.ok) {
        throw new Error(`cart.js failed with status ${response.status}`);
      }

      return response.json();
    }

    async addVariantToCart(variantId) {
      const response = await fetch(`${window.Shopify.routes.root}cart/add.js`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          items: [{ id: Number(variantId), quantity: 1 }]
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.description || data?.message || `cart/add.js failed with status ${response.status}`
        );
      }

      return data;
    }

    async removeVariantFromCart(variantId) {
      const cart = await this.fetchCart();
      const lineIndex = cart.items.findIndex(
        (cartItem) => Number(cartItem.variant_id) === Number(variantId)
      );

      if (lineIndex === -1) return;

      const response = await fetch(`${window.Shopify.routes.root}cart/change.js`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          line: lineIndex + 1,
          quantity: 0
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.description || data?.message || `cart/change.js failed with status ${response.status}`
        );
      }

      return data;
    }

    async addUpsellToCart(item, checkbox) {
      const variantId = this.getVariantIdFromItem(item);
      if (!variantId) {
        checkbox.checked = false;
        this.updateItemVisualState(item);
        return;
      }

      item.dataset.busy = 'true';

      try {
        const cart = await this.fetchCart();
        const exists = cart.items.some(
          (cartItem) => Number(cartItem.variant_id) === Number(variantId)
        );

        if (!exists) {
          await this.addVariantToCart(variantId);
        }

        await this.refreshDrawer();
        await this.syncCheckboxesFromCart();
      } catch (error) {
        checkbox.checked = false;
        this.updateItemVisualState(item);
        console.error('Product upsell add failed:', error);
      } finally {
        item.dataset.busy = 'false';
      }
    }

    async removeUpsellFromCart(item, checkbox) {
      const variantId = this.getVariantIdFromItem(item);
      if (!variantId) {
        checkbox.checked = false;
        this.updateItemVisualState(item);
        return;
      }

      item.dataset.busy = 'true';

      try {
        await this.removeVariantFromCart(variantId);
        await this.refreshDrawer();
        await this.syncCheckboxesFromCart();
      } catch (error) {
        checkbox.checked = true;
        this.updateItemVisualState(item);
        console.error('Product upsell remove failed:', error);
      } finally {
        item.dataset.busy = 'false';
      }
    }

    async refreshDrawer() {
      const cartDrawer = document.querySelector('cart-drawer');
      if (!cartDrawer) return false;

      const response = await fetch(`${window.Shopify.routes.root}?section_id=cart-drawer`, {
        headers: { Accept: 'text/html' },
        credentials: 'same-origin'
      });

      if (!response.ok) {
        throw new Error(`cart drawer section fetch failed with status ${response.status}`);
      }

      const htmlText = await response.text();
      const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
      const newCartDrawer = parsed.querySelector('cart-drawer');

      if (!newCartDrawer) {
        throw new Error('Updated cart-drawer element not found in section response');
      }

            const wasOpen =
        cartDrawer.classList.contains('active') ||
        cartDrawer.hasAttribute('open');

      cartDrawer.innerHTML = newCartDrawer.innerHTML;

      if (wasOpen && typeof cartDrawer.open === 'function') {
        cartDrawer.open();
      }

      return true;
    }

    async syncCheckboxesFromCart() {
      try {
        const cart = await this.fetchCart();

        this.querySelectorAll('.option-item[data-product-id]').forEach((item) => {
          const checkbox = item.querySelector('.option-checkbox');
          if (!checkbox) return;

          const variantId = this.getVariantIdFromItem(item);
          checkbox.checked =
            !!variantId &&
            cart.items.some(
              (cartItem) => Number(cartItem.variant_id) === Number(variantId)
            );

          this.updateItemVisualState(item);
        });
      } catch (error) {
        console.warn('Product upsell checkbox sync failed:', error);
      }
    }

    async syncCheckboxForItem(item) {
      try {
        const cart = await this.fetchCart();
        const checkbox = item?.querySelector('.option-checkbox');
        if (!checkbox) return;

        const variantId = this.getVariantIdFromItem(item);
        checkbox.checked =
          !!variantId &&
          cart.items.some(
            (cartItem) => Number(cartItem.variant_id) === Number(variantId)
          );

        this.updateItemVisualState(item);
      } catch (error) {
        console.warn('Product upsell single checkbox sync failed:', error);
      }
    }

    getSelectedProducts() {
      const checkedBoxes = this.querySelectorAll('.option-checkbox:checked');
      const items = [];

      checkedBoxes.forEach((checkbox) => {
        const item = checkbox.closest('.option-item[data-product-id]');
        if (!item) return;

        const variantId = this.getVariantIdFromItem(item);
        if (!variantId) return;

        items.push({
          id: variantId,
          quantity: 1
        });
      });

      return items;
    }
  }

  if (!customElements.get('upsell-add-on')) {
    customElements.define('upsell-add-on', CHSUpsellAddOn);
  }

  window.CHSUpsellAddOn = CHSUpsellAddOn;
})();