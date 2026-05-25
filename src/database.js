const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const DEFAULT_DATA = {
  categories: [
    {
      id: "cat-grillades",
      name: "Grillades",
      description: "Viandes et poissons braisés",
      active: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
    {
      id: "cat-boissons",
      name: "Boissons",
      description: "Boissons locales et jus",
      active: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
  ],
  products: [
    {
      id: "prod-poulet",
      categoryId: "cat-grillades",
      name: "Poulet mayo",
      price: 12000,
      active: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
    {
      id: "prod-jus",
      categoryId: "cat-boissons",
      name: "Jus de bissap",
      price: 2500,
      active: true,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
  ],
  invoices: [],
  onboardingResponses: [],
  cvApplications: [],
  imageUploads: [],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createDatabase(filePath) {
  const dbFile = filePath || path.join(process.cwd(), "data", "jbonito-db.json");

  function ensureDatabase() {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    if (!fs.existsSync(dbFile)) {
      write(clone(DEFAULT_DATA));
    }
  }

  function read() {
    ensureDatabase();
    const raw = fs.readFileSync(dbFile, "utf8");
    let parsed;
    try {
      parsed = raw.trim() ? JSON.parse(raw) : {};
    } catch (error) {
      throw Object.assign(new Error("Base de données JSON illisible."), {
        status: 500,
        cause: error,
      });
    }
    const defaults = clone(DEFAULT_DATA);
    return {
      ...defaults,
      ...parsed,
      categories: Array.isArray(parsed.categories) ? parsed.categories : defaults.categories,
      products: Array.isArray(parsed.products) ? parsed.products : defaults.products,
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : defaults.invoices,
      onboardingResponses: Array.isArray(parsed.onboardingResponses)
        ? parsed.onboardingResponses
        : defaults.onboardingResponses,
      cvApplications: Array.isArray(parsed.cvApplications)
        ? parsed.cvApplications
        : defaults.cvApplications,
      imageUploads: Array.isArray(parsed.imageUploads) ? parsed.imageUploads : defaults.imageUploads,
    };
  }

  function write(data) {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    const tempFile = `${dbFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tempFile, `${JSON.stringify(data, null, 2)}\n`);
      fs.renameSync(tempFile, dbFile);
    } catch (error) {
      fs.rmSync(tempFile, { force: true });
      throw error;
    }
  }

  function transaction(mutator) {
    const data = read();
    const result = mutator(data);
    write(data);
    return result;
  }

  return {
    read,
    write,
    transaction,
    id(prefix) {
      return `${prefix}-${crypto.randomUUID()}`;
    },
  };
}

module.exports = {
  DEFAULT_DATA,
  createDatabase,
};
