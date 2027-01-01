-- Migration 0009: search by meaning. A company's documents are stored as passages, one
-- numbered rule per row, each with its embedding: the 1,024 numbers that the model bge-m3
-- makes from the text. Texts with a similar meaning get similar numbers.

-- pgvector adds the "vector" type and <=>, which measures how far apart two of them are.
CREATE EXTENSION IF NOT EXISTS vector;

-- One row per document, such as "returns". Like the cover of a rules register.
CREATE TABLE policy_documents (
  org_id      text NOT NULL,
  document_id text NOT NULL CHECK (document_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(document_id) <= 60),
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);

-- One row per rule. Like one line of the register.
CREATE TABLE policy_passages (
  org_id          text    NOT NULL,
  document_id     text    NOT NULL,
  line            integer NOT NULL CHECK (line > 0),   -- with the document, this is the citation
  content         text    NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  -- On the same row as the company, on purpose: in a table of their own, a search could
  -- come back short with no error (lesson 19.13).
  embedding       vector(1024) NOT NULL,
  -- Which model made the numbers. Two models can't be compared.
  embedding_model text    NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  -- Deleting a document deletes its passages, and a passage can't join another company's document.
  FOREIGN KEY (org_id, document_id) REFERENCES policy_documents (org_id, document_id) ON DELETE CASCADE
);

-- Products are found by their description. It starts empty for a new product, and the
-- embedding is filled in by npm run embed (instruction 4).
ALTER TABLE products
  ADD COLUMN description           text CHECK (length(description) BETWEEN 1 AND 500),
  ADD COLUMN description_embedding vector(1024),
  ADD COLUMN description_embedding_model text,
  ADD CONSTRAINT embedding_names_its_model
    CHECK ((description_embedding IS NULL) = (description_embedding_model IS NULL));

-- The sample products have the same names in every company that was seeded, so this
-- describes them all. It runs as the owner, who sees every company.
UPDATE products AS p
   SET description = d.description
  FROM (VALUES
    ('Basmati Rice 5kg',     'Long-grain white rice for biryani, pulao and everyday family meals.'),
    ('Black Tea 500g',       'Strong loose tea leaves for a hot cup of milky chai in the morning.'),
    ('Chocolate Biscuits',   'Sweet, crunchy cocoa cookies that children enjoy with milk.'),
    ('Cooking Oil 3L',       'Vegetable oil for frying, baking and daily cooking at home.'),
    ('Dish Soap 1L',         'Washing-up liquid that removes grease from plates, pots and glasses.'),
    ('Green Tea 100g',       'Light herbal-style tea without milk, chosen by people watching their weight.'),
    ('Honey 500g',           'Pure natural sweetener from bees, spread on bread or stirred into warm drinks.'),
    ('Instant Coffee 200g',  'Coffee powder that dissolves in hot water, for a quick drink that keeps you awake.'),
    ('Laundry Powder 2kg',   'Detergent for cleaning clothes in a washing machine or by hand.'),
    ('Mango Juice 1L',       'Chilled fruit drink, refreshing on a hot summer day.'),
    ('Potato Chips',         'Thin, salty, crispy snack for parties and school lunch boxes.'),
    ('Red Lentils 1kg',      'Quick-cooking masoor daal, a cheap source of protein for soups and curries.'),
    ('Salted Peanuts',       'Roasted nuts with salt, a filling snack to share with guests.')
  ) AS d (name, description)
 WHERE p.name = d.name;

-- The same lock as every other table (0006).
CREATE POLICY one_company ON policy_documents
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY one_company ON policy_passages
  USING      (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
ALTER TABLE policy_documents ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
ALTER TABLE policy_passages  ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;

-- DELETE is needed too: a new version of a document replaces its old passages.
GRANT SELECT, INSERT, UPDATE, DELETE ON policy_documents, policy_passages TO sales_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages FROM PUBLIC, sales_connector, CURRENT_USER;
