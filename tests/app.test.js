const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const request = require("supertest");

const { DEFAULT_DATA, createDatabase } = require("../src/database");
const { createApp } = require("../src/server");

const tempRoots = new Set();

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jbonito-"));
  tempRoots.add(root);
  return root;
}

test.after(() => {
  for (const root of tempRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function makeTestApp() {
  const root = makeTempRoot();
  const dbFile = path.join(root, "db.json");
  const uploadRoot = path.join(root, "uploads");
  return {
    app: createApp({ dbFile, uploadRoot }),
    dbFile,
    root,
  };
}

function readDb(dbFile) {
  return JSON.parse(fs.readFileSync(dbFile, "utf8"));
}

test("conserve les données de démarrage quand le fichier JSON est partiel", () => {
  const root = makeTempRoot();
  const dbFile = path.join(root, "db.json");
  fs.writeFileSync(dbFile, "{}\n");

  const data = createDatabase(dbFile).read();

  assert.deepEqual(data.categories, DEFAULT_DATA.categories);
  assert.deepEqual(data.products, DEFAULT_DATA.products);
});

test("recalcule les factures avec le prix produit le plus récent", async () => {
  const { app } = makeTestApp();

  const productsResponse = await request(app).get("/api/products").expect(200);
  const product = productsResponse.body.products[0];

  await request(app)
    .post("/api/invoices/quote")
    .send({ items: [{ productId: product.id, quantity: 2 }] })
    .expect(200)
    .expect((response) => {
      assert.equal(response.body.quote.total, product.price * 2);
    });

  await request(app).put(`/api/products/${product.id}`).send({ price: 15000 }).expect(200);

  await request(app)
    .post("/api/invoices/quote")
    .send({ items: [{ productId: product.id, quantity: 2 }] })
    .expect(200)
    .expect((response) => {
      assert.equal(response.body.quote.items[0].unitPrice, 15000);
      assert.equal(response.body.quote.total, 30000);
    });
});

test("permet de mettre à jour une facture existante après désactivation du produit", async () => {
  const { app } = makeTestApp();

  const productsResponse = await request(app).get("/api/products").expect(200);
  const product = productsResponse.body.products[0];
  const invoiceResponse = await request(app)
    .post("/api/invoices")
    .send({ items: [{ productId: product.id, quantity: 1 }], paymentMethod: "cash" })
    .expect(201);

  await request(app).put(`/api/products/${product.id}`).send({ active: false }).expect(200);

  await request(app)
    .put(`/api/invoices/${invoiceResponse.body.invoice.id}`)
    .send({ paymentMethod: "mpesa" })
    .expect(200)
    .expect((response) => {
      assert.equal(response.body.invoice.paymentMethod, "mpesa");
      assert.equal(response.body.invoice.total, invoiceResponse.body.invoice.total);
    });
});

test("permet de créer, modifier et désactiver une catégorie", async () => {
  const { app } = makeTestApp();

  const createResponse = await request(app)
    .post("/api/categories")
    .send({ name: "Desserts", description: "Douceurs maison" })
    .expect(201);

  const categoryId = createResponse.body.category.id;
  assert.equal(createResponse.body.category.active, true);

  await request(app)
    .put(`/api/categories/${categoryId}`)
    .send({ name: "Desserts Jibonito", active: false })
    .expect(200)
    .expect((response) => {
      assert.equal(response.body.category.name, "Desserts Jibonito");
      assert.equal(response.body.category.active, false);
    });

  await request(app)
    .delete(`/api/categories/${categoryId}`)
    .expect(200)
    .expect((response) => {
      assert.equal(response.body.deleted, true);
    });
});

test("retourne une erreur JSON stable pour les uploads image invalides", async () => {
  const { app } = makeTestApp();

  await request(app)
    .post("/api/uploads/images")
    .attach("image", Buffer.from("not an image"), "notes.txt")
    .expect(400)
    .expect((response) => {
      assert.match(response.body.error.message, /Type de fichier/);
    });
});

test("importe les images valides sans interrompre l'API", async () => {
  const { app } = makeTestApp();
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52,
  ]);

  await request(app)
    .post("/api/uploads/images")
    .attach("image", png, "plat.png")
    .expect(201)
    .expect((response) => {
      assert.equal(response.body.upload.mimeType, "image/png");
      assert.match(response.body.upload.url, /\/uploads\/images\//);
    });
});

test("expose MPESA, Orange Money et Airtel Money comme moyens de paiement", async () => {
  const { app } = makeTestApp();

  await request(app)
    .get("/api/payment-methods")
    .expect(200)
    .expect((response) => {
      const ids = response.body.paymentMethods.map((method) => method.id);
      assert.ok(ids.includes("mpesa"));
      assert.ok(ids.includes("orange_money"));
      assert.ok(ids.includes("airtel_money"));
    });
});

test("sauvegarde le champ onboarding en base", async () => {
  const { app, dbFile } = makeTestApp();

  await request(app)
    .post("/api/onboarding")
    .send({ howDidYouHear: "Facebook / Instagram" })
    .expect(201);

  const db = readDb(dbFile);
  assert.equal(db.onboardingResponses[0].howDidYouHear, "Facebook / Instagram");
});

test("enregistre une candidature CV PDF avec les informations personnelles", async () => {
  const { app, dbFile } = makeTestApp();

  await request(app)
    .post("/api/recruitment/cv")
    .field("firstName", "Amina")
    .field("lastName", "Kabasele")
    .field("email", "amina@example.com")
    .field("phone", "+243810000000")
    .field("position", "Serveuse")
    .attach("cv", Buffer.from("%PDF-1.4 test"), "amina.pdf")
    .expect(201)
    .expect((response) => {
      assert.equal(response.body.application.firstName, "Amina");
      assert.equal(response.body.application.file.mimeType, "application/pdf");
    });

  const db = readDb(dbFile);
  assert.equal(db.cvApplications[0].email, "amina@example.com");
});

test("rejette les emails CV invalides et supprime le fichier déjà uploadé", async () => {
  const { app, root } = makeTestApp();

  await request(app)
    .post("/api/recruitment/cv")
    .field("firstName", "Amina")
    .field("lastName", "Kabasele")
    .field("email", "pas-un-email")
    .field("phone", "+243810000000")
    .attach("cv", Buffer.from("%PDF-1.4 test"), "amina.pdf")
    .expect(400)
    .expect((response) => {
      assert.match(response.body.error.message, /email.*invalide/i);
    });

  const cvDir = path.join(root, "uploads", "cv");
  const files = fs.existsSync(cvDir) ? fs.readdirSync(cvDir) : [];
  assert.deepEqual(files, []);
});
