const PAYMENT_METHODS = [
  { id: "cash", label: "Espèces" },
  { id: "card", label: "Carte bancaire" },
  { id: "mpesa", label: "MPESA" },
  { id: "orange_money", label: "Orange Money" },
  { id: "airtel_money", label: "Airtel Money" },
];

const IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const CV_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

module.exports = {
  PAYMENT_METHODS,
  IMAGE_MIME_TYPES,
  CV_MIME_TYPES,
};
