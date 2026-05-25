const state = {
  categories: [],
  products: [],
  paymentMethods: [],
  invoiceItems: [],
  imagePreviewUrl: null,
};

const formatter = new Intl.NumberFormat("fr-CD", {
  style: "currency",
  currency: "CDF",
  maximumFractionDigits: 0,
});

function $(selector) {
  return document.querySelector(selector);
}

function toast(message) {
  const target = $("#toast");
  target.textContent = message;
  window.clearTimeout(toast.timeout);
  toast.timeout = window.setTimeout(() => {
    target.textContent = "";
  }, 4000);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[character];
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: options.body instanceof FormData ? {} : { "Content-Type": "application/json" },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message || "Une erreur est survenue.");
  }
  return payload;
}

function runSafely(handler) {
  return async (event) => {
    try {
      await handler(event);
    } catch (error) {
      console.error(error);
      toast(error.message || "Une erreur est survenue.");
    }
  };
}

function fillSelect(select, entries, getLabel) {
  select.innerHTML = "";
  entries.forEach((entry) => {
    const option = document.createElement("option");
    option.value = entry.id;
    option.textContent = getLabel(entry);
    select.append(option);
  });
}

function renderCategories() {
  const list = $("#category-list");
  list.innerHTML = "";
  state.categories.forEach((category) => {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(category.name)}</strong>
        <div class="muted">${escapeHtml(category.description || "Sans description")} · ${
          category.active ? "Active" : "Inactive"
        }</div>
      </div>
      <div class="row-actions">
        <button type="button" class="ghost" data-edit="${category.id}">Modifier</button>
        <button type="button" class="secondary" data-delete="${category.id}">Désactiver/Supprimer</button>
      </div>
    `;
    list.append(row);
  });

  list.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const category = state.categories.find((item) => item.id === button.dataset.edit);
      $("#category-id").value = category.id;
      $("#category-name").value = category.name;
      $("#category-description").value = category.description || "";
      $("#category-active").checked = category.active !== false;
    });
  });

  list.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener(
      "click",
      runSafely(async () => {
        await api(`/api/categories/${button.dataset.delete}`, { method: "DELETE" });
        await loadCatalog();
        toast("Catégorie mise à jour.");
      }),
    );
  });
}

function renderCatalogControls() {
  const activeProducts = state.products.filter((product) => product.active !== false);
  fillSelect($("#invoice-product"), activeProducts, (product) => `${product.name} - ${formatter.format(product.price)}`);
  fillSelect($("#price-product"), activeProducts, (product) => product.name);

  const selectedPriceProduct = state.products.find((product) => product.id === $("#price-product").value);
  $("#price-value").value = selectedPriceProduct ? selectedPriceProduct.price : "";

  fillSelect($("#payment-method"), state.paymentMethods, (method) => method.label);
}

async function renderInvoice() {
  const lines = $("#invoice-lines");
  if (state.invoiceItems.length === 0) {
    lines.innerHTML = '<p class="muted">Aucun article ajouté.</p>';
    $("#invoice-total").textContent = formatter.format(0);
    return;
  }

  const { quote } = await api("/api/invoices/quote", {
    method: "POST",
    body: JSON.stringify({ items: state.invoiceItems }),
  });

  lines.innerHTML = "";
  quote.items.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(item.productName)}</strong>
        <div class="muted">${item.quantity} x ${formatter.format(item.unitPrice)}</div>
      </div>
      <div class="row-actions">
        <strong>${formatter.format(item.lineTotal)}</strong>
        <button type="button" class="secondary" data-remove="${index}">Retirer</button>
      </div>
    `;
    lines.append(row);
  });
  $("#invoice-total").textContent = formatter.format(quote.total);

  lines.querySelectorAll("[data-remove]").forEach((button) => {
    button.addEventListener(
      "click",
      runSafely(async () => {
        state.invoiceItems.splice(Number(button.dataset.remove), 1);
        await renderInvoice();
      }),
    );
  });
}

async function loadCatalog() {
  const [categoriesPayload, productsPayload, paymentPayload] = await Promise.all([
    api("/api/categories"),
    api("/api/products"),
    api("/api/payment-methods"),
  ]);
  state.categories = categoriesPayload.categories;
  state.products = productsPayload.products;
  state.paymentMethods = paymentPayload.paymentMethods;
  renderCategories();
  renderCatalogControls();
  await renderInvoice();
}

async function loadCvApplications() {
  const { applications } = await api("/api/recruitment/cv");
  const list = $("#cv-list");
  list.innerHTML = "";
  applications.forEach((application) => {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(application.firstName)} ${escapeHtml(application.lastName)}</strong>
        <div class="muted">${escapeHtml(application.email)} · ${escapeHtml(
          application.phone,
        )} · ${
          escapeHtml(application.position || "Poste non précisé")
        }</div>
      </div>
      <a href="${escapeHtml(application.file.url)}" target="_blank" rel="noreferrer">Voir le CV</a>
    `;
    list.append(row);
  });
}

function bindForms() {
  $("#category-form").addEventListener(
    "submit",
    runSafely(async (event) => {
      event.preventDefault();
      const id = $("#category-id").value;
      const body = {
        name: $("#category-name").value,
        description: $("#category-description").value,
        active: $("#category-active").checked,
      };
      await api(id ? `/api/categories/${id}` : "/api/categories", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      event.target.reset();
      $("#category-active").checked = true;
      $("#category-id").value = "";
      await loadCatalog();
      toast("Catégorie enregistrée.");
    }),
  );

  $("#add-invoice-item").addEventListener(
    "click",
    runSafely(async () => {
      const productId = $("#invoice-product").value;
      const quantity = Number($("#invoice-quantity").value || 1);
      const existing = state.invoiceItems.find((item) => item.productId === productId);
      if (existing) {
        existing.quantity += quantity;
      } else {
        state.invoiceItems.push({ productId, quantity });
      }
      await renderInvoice();
    }),
  );

  $("#product-price-form").addEventListener(
    "submit",
    runSafely(async (event) => {
      event.preventDefault();
      const productId = $("#price-product").value;
      await api(`/api/products/${productId}`, {
        method: "PUT",
        body: JSON.stringify({ price: $("#price-value").value }),
      });
      await loadCatalog();
      toast("Prix produit mis à jour et facture recalculée.");
    }),
  );

  $("#price-product").addEventListener("change", () => {
    const product = state.products.find((item) => item.id === $("#price-product").value);
    $("#price-value").value = product ? product.price : "";
  });

  $("#save-invoice").addEventListener(
    "click",
    runSafely(async () => {
      await api("/api/invoices", {
        method: "POST",
        body: JSON.stringify({
          items: state.invoiceItems,
          paymentMethod: $("#payment-method").value,
        }),
      });
      state.invoiceItems = [];
      await renderInvoice();
      toast("Facture enregistrée.");
    }),
  );

  $("#image-input").addEventListener("change", () => {
    const file = $("#image-input").files[0];
    const preview = $("#image-preview");
    if (state.imagePreviewUrl) {
      URL.revokeObjectURL(state.imagePreviewUrl);
      state.imagePreviewUrl = null;
    }
    preview.hidden = true;
    preview.removeAttribute("src");

    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("Choisissez une image valide.");
      return;
    }

    state.imagePreviewUrl = URL.createObjectURL(file);
    preview.onload = () => {
      preview.hidden = false;
    };
    preview.onerror = () => {
      preview.hidden = true;
      toast("Impossible de prévisualiser cette image.");
    };
    preview.src = state.imagePreviewUrl;
  });

  $("#image-form").addEventListener(
    "submit",
    runSafely(async (event) => {
      event.preventDefault();
      const formData = new FormData(event.target);
      await api("/api/uploads/images", { method: "POST", body: formData });
      event.target.reset();
      $("#image-preview").hidden = true;
      toast("Image importée.");
    }),
  );

  $("#onboarding-form").addEventListener(
    "submit",
    runSafely(async (event) => {
      event.preventDefault();
      await api("/api/onboarding", {
        method: "POST",
        body: JSON.stringify({ howDidYouHear: $("#how-did-you-hear").value }),
      });
      event.target.reset();
      toast("Réponse onboarding sauvegardée.");
    }),
  );

  $("#cv-form").addEventListener(
    "submit",
    runSafely(async (event) => {
      event.preventDefault();
      const formData = new FormData(event.target);
      await api("/api/recruitment/cv", { method: "POST", body: formData });
      event.target.reset();
      await loadCvApplications();
      toast("CV déposé.");
    }),
  );
}

document.addEventListener(
  "DOMContentLoaded",
  runSafely(async () => {
    bindForms();
    await loadCatalog();
    await loadCvApplications();
  }),
);
