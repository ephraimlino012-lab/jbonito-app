const express = require("express");
const multer = require("multer");
const path = require("node:path");
const fs = require("node:fs");

const { createDatabase } = require("./database");
const { buildInvoice, normalizePrice, recalculateInvoice, quoteInvoiceItems } = require("./billing");
const { CV_MIME_TYPES, IMAGE_MIME_TYPES, PAYMENT_METHODS } = require("./constants");

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_CV_SIZE = 10 * 1024 * 1024;

function safeName(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function requiredString(value, label) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    throw Object.assign(new Error(`${label} est obligatoire.`), { status: 400 });
  }
  return trimmed;
}

function requiredEmail(value, label) {
  const email = requiredString(value, label).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error(`${label} est invalide.`), { status: 400 });
  }
  return email;
}

function cleanupUploadedFile(file) {
  if (!file?.path) {
    return;
  }

  try {
    fs.rmSync(file.path, { force: true });
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Impossible de supprimer le fichier uploadé ${file.path}: ${error.message}`);
    }
  }
}

function createUploader({ uploadDir, allowedMimeTypes, allowedExtensions, maxSize }) {
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: uploadDir,
    filename(_req, file, callback) {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const base = safeName(path.basename(file.originalname || "fichier", ext)) || "fichier";
      callback(null, `${Date.now()}-${base}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxSize },
    fileFilter(_req, file, callback) {
      const ext = path.extname(file.originalname || "").toLowerCase();
      if (allowedMimeTypes.has(file.mimetype) && allowedExtensions.has(ext)) {
        callback(null, true);
        return;
      }
      callback(Object.assign(new Error("Type de fichier non supporté."), { status: 400 }));
    },
  });
}

function createApp(options = {}) {
  const db = createDatabase(options.dbFile);
  const uploadRoot = options.uploadRoot || path.join(process.cwd(), "uploads");
  const imageUploadDir = path.join(uploadRoot, "images");
  const cvUploadDir = path.join(uploadRoot, "cv");
  const imageUploader = createUploader({
    uploadDir: imageUploadDir,
    allowedMimeTypes: IMAGE_MIME_TYPES,
    allowedExtensions: new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]),
    maxSize: MAX_IMAGE_SIZE,
  });
  const cvUploader = createUploader({
    uploadDir: cvUploadDir,
    allowedMimeTypes: CV_MIME_TYPES,
    allowedExtensions: new Set([".pdf", ".docx"]),
    maxSize: MAX_CV_SIZE,
  });

  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use("/uploads", express.static(uploadRoot));
  app.use(express.static(path.join(process.cwd(), "public")));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/payment-methods", (_req, res) => {
    res.json({ paymentMethods: PAYMENT_METHODS });
  });

  app.get("/api/categories", (_req, res) => {
    const data = db.read();
    res.json({ categories: data.categories });
  });

  app.post("/api/categories", (req, res, next) => {
    try {
      const name = requiredString(req.body.name, "Le nom de la catégorie");
      const description = String(req.body.description || "").trim();

      const category = db.transaction((data) => {
        const duplicate = data.categories.find(
          (item) => item.name.toLowerCase() === name.toLowerCase(),
        );
        if (duplicate) {
          throw Object.assign(new Error("Cette catégorie existe déjà."), { status: 409 });
        }

        const now = new Date().toISOString();
        const created = {
          id: db.id("cat"),
          name,
          description,
          active: req.body.active === undefined ? true : Boolean(req.body.active),
          createdAt: now,
          updatedAt: now,
        };
        data.categories.push(created);
        return created;
      });

      res.status(201).json({ category });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/categories/:id", (req, res, next) => {
    try {
      const category = db.transaction((data) => {
        const existing = data.categories.find((item) => item.id === req.params.id);
        if (!existing) {
          throw Object.assign(new Error("Catégorie introuvable."), { status: 404 });
        }

        if (req.body.name !== undefined) {
          const name = requiredString(req.body.name, "Le nom de la catégorie");
          const duplicate = data.categories.find(
            (item) =>
              item.id !== existing.id && item.name.toLowerCase() === name.toLowerCase(),
          );
          if (duplicate) {
            throw Object.assign(new Error("Cette catégorie existe déjà."), { status: 409 });
          }
          existing.name = name;
        }
        if (req.body.description !== undefined) {
          existing.description = String(req.body.description || "").trim();
        }
        if (req.body.active !== undefined) {
          existing.active = Boolean(req.body.active);
        }
        existing.updatedAt = new Date().toISOString();
        return existing;
      });

      res.json({ category });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/categories/:id", (req, res, next) => {
    try {
      const result = db.transaction((data) => {
        const index = data.categories.findIndex((item) => item.id === req.params.id);
        if (index === -1) {
          throw Object.assign(new Error("Catégorie introuvable."), { status: 404 });
        }

        const hasProducts = data.products.some((product) => product.categoryId === req.params.id);
        if (hasProducts) {
          data.categories[index].active = false;
          data.categories[index].updatedAt = new Date().toISOString();
          return { category: data.categories[index], deleted: false };
        }

        const [category] = data.categories.splice(index, 1);
        return { category, deleted: true };
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/products", (_req, res) => {
    const data = db.read();
    res.json({ products: data.products });
  });

  app.post("/api/products", (req, res, next) => {
    try {
      const product = db.transaction((data) => {
        const name = requiredString(req.body.name, "Le nom du produit");
        const categoryId = requiredString(req.body.categoryId, "La catégorie");
        const category = data.categories.find((item) => item.id === categoryId);
        if (!category || category.active === false) {
          throw Object.assign(new Error("Catégorie introuvable ou inactive."), { status: 400 });
        }

        const now = new Date().toISOString();
        const created = {
          id: db.id("prod"),
          categoryId,
          name,
          price: normalizePrice(req.body.price),
          active: req.body.active === undefined ? true : Boolean(req.body.active),
          createdAt: now,
          updatedAt: now,
        };
        data.products.push(created);
        return created;
      });

      res.status(201).json({ product });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/products/:id", (req, res, next) => {
    try {
      const product = db.transaction((data) => {
        const existing = data.products.find((item) => item.id === req.params.id);
        if (!existing) {
          throw Object.assign(new Error("Produit introuvable."), { status: 404 });
        }

        if (req.body.name !== undefined) {
          existing.name = requiredString(req.body.name, "Le nom du produit");
        }
        if (req.body.categoryId !== undefined) {
          const category = data.categories.find((item) => item.id === req.body.categoryId);
          if (!category || category.active === false) {
            throw Object.assign(new Error("Catégorie introuvable ou inactive."), { status: 400 });
          }
          existing.categoryId = req.body.categoryId;
        }
        if (req.body.price !== undefined) {
          existing.price = normalizePrice(req.body.price);
        }
        if (req.body.active !== undefined) {
          existing.active = Boolean(req.body.active);
        }
        existing.updatedAt = new Date().toISOString();
        return existing;
      });

      res.json({ product });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/invoices/quote", (req, res, next) => {
    try {
      const data = db.read();
      res.json({ quote: quoteInvoiceItems(req.body.items, data.products) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/invoices", (req, res, next) => {
    try {
      const invoice = db.transaction((data) => {
        const created = buildInvoice({
          id: db.id("inv"),
          items: req.body.items,
          products: data.products,
          paymentMethod: req.body.paymentMethod,
          status: req.body.status || "draft",
        });
        data.invoices.push(created);
        return created;
      });

      res.status(201).json({ invoice });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/invoices/:id", (req, res, next) => {
    try {
      const invoice = db.transaction((data) => {
        const index = data.invoices.findIndex((item) => item.id === req.params.id);
        if (index === -1) {
          throw Object.assign(new Error("Facture introuvable."), { status: 404 });
        }

        data.invoices[index] = recalculateInvoice(data.invoices[index], data.products, {
          items: req.body.items,
          paymentMethod: req.body.paymentMethod,
        });
        return data.invoices[index];
      });

      res.json({ invoice });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/uploads/images", imageUploader.single("image"), (req, res, next) => {
    try {
      if (!req.file) {
        throw Object.assign(new Error("Image obligatoire."), { status: 400 });
      }

      const upload = db.transaction((data) => {
        const created = {
          id: db.id("img"),
          originalName: req.file.originalname,
          filename: req.file.filename,
          mimeType: req.file.mimetype,
          size: req.file.size,
          url: `/uploads/images/${req.file.filename}`,
          createdAt: new Date().toISOString(),
        };
        data.imageUploads.push(created);
        return created;
      });

      res.status(201).json({ upload });
    } catch (error) {
      cleanupUploadedFile(req.file);
      next(error);
    }
  });

  app.post("/api/onboarding", (req, res, next) => {
    try {
      const response = db.transaction((data) => {
        const howDidYouHear = requiredString(
          req.body.howDidYouHear,
          "Le champ Comment avez-vous connu Jibonito ?",
        );
        const created = {
          id: db.id("onboarding"),
          howDidYouHear,
          createdAt: new Date().toISOString(),
        };
        data.onboardingResponses.push(created);
        return created;
      });

      res.status(201).json({ response });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/recruitment/cv", (_req, res) => {
    const data = db.read();
    res.json({ applications: data.cvApplications });
  });

  app.post("/api/recruitment/cv", cvUploader.single("cv"), (req, res, next) => {
    try {
      if (!req.file) {
        throw Object.assign(new Error("CV PDF ou DOCX obligatoire."), { status: 400 });
      }

      const application = db.transaction((data) => {
        const created = {
          id: db.id("cv"),
          firstName: requiredString(req.body.firstName, "Le prénom"),
          lastName: requiredString(req.body.lastName, "Le nom"),
          email: requiredEmail(req.body.email, "L'email"),
          phone: requiredString(req.body.phone, "Le téléphone"),
          position: String(req.body.position || "").trim(),
          message: String(req.body.message || "").trim(),
          file: {
            originalName: req.file.originalname,
            filename: req.file.filename,
            mimeType: req.file.mimetype,
            size: req.file.size,
            url: `/uploads/cv/${req.file.filename}`,
          },
          createdAt: new Date().toISOString(),
        };
        data.cvApplications.push(created);
        return created;
      });

      res.status(201).json({ application });
    } catch (error) {
      cleanupUploadedFile(req.file);
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    const status = error.status || (error.code === "LIMIT_FILE_SIZE" ? 413 : 500);
    res.status(status).json({
      error: {
        message:
          error.code === "LIMIT_FILE_SIZE"
            ? "Le fichier dépasse la taille maximale autorisée."
            : error.message || "Erreur serveur.",
      },
    });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  app.listen(port, () => {
    console.log(`Jibonito app disponible sur http://localhost:${port}`);
  });
}

module.exports = {
  createApp,
};
