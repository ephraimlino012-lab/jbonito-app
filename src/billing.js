const { PAYMENT_METHODS } = require("./constants");

function normalizeQuantity(quantity) {
  const value = Number(quantity);
  if (!Number.isFinite(value) || value <= 0) {
    throw Object.assign(new Error("La quantité doit être supérieure à zéro."), {
      status: 400,
    });
  }
  return Math.round(value * 100) / 100;
}

function normalizePrice(price) {
  const value = Number(price);
  if (!Number.isFinite(value) || value < 0) {
    throw Object.assign(new Error("Le prix doit être un nombre positif."), {
      status: 400,
    });
  }
  return Math.round(value);
}

function assertPaymentMethod(paymentMethod) {
  if (!paymentMethod) {
    return "cash";
  }
  if (!PAYMENT_METHODS.some((method) => method.id === paymentMethod)) {
    throw Object.assign(new Error("Moyen de paiement invalide."), {
      status: 400,
    });
  }
  return paymentMethod;
}

function quoteInvoiceItems(items, products) {
  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error("Ajoutez au moins un article à la facture."), {
      status: 400,
    });
  }

  const productsById = new Map(products.map((product) => [product.id, product]));
  const normalizedItems = items.map((item) => {
    const product = productsById.get(item.productId);
    if (!product || product.active === false) {
      throw Object.assign(new Error("Produit introuvable ou inactif."), {
        status: 400,
      });
    }

    const quantity = normalizeQuantity(item.quantity);
    const unitPrice = normalizePrice(product.price);

    return {
      productId: product.id,
      productName: product.name,
      categoryId: product.categoryId,
      quantity,
      unitPrice,
      lineTotal: Math.round(quantity * unitPrice),
    };
  });

  const subtotal = normalizedItems.reduce((sum, item) => sum + item.lineTotal, 0);

  return {
    items: normalizedItems,
    subtotal,
    total: subtotal,
  };
}

function buildInvoice({ id, items, products, paymentMethod, status = "draft", now }) {
  const quote = quoteInvoiceItems(items, products);
  const timestamp = now || new Date().toISOString();

  return {
    id,
    status,
    paymentMethod: assertPaymentMethod(paymentMethod),
    ...quote,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function recalculateInvoice(invoice, products, patch = {}) {
  const paymentMethod =
    patch.paymentMethod === undefined ? invoice.paymentMethod : patch.paymentMethod;
  const quote =
    patch.items === undefined
      ? {
          items: invoice.items,
          subtotal: invoice.subtotal,
          total: invoice.total,
        }
      : quoteInvoiceItems(patch.items, products);

  return {
    ...invoice,
    ...quote,
    paymentMethod: assertPaymentMethod(paymentMethod),
    updatedAt: new Date().toISOString(),
  };
}

module.exports = {
  assertPaymentMethod,
  buildInvoice,
  normalizePrice,
  quoteInvoiceItems,
  recalculateInvoice,
};
