-- Migration 0002: first normal form (1NF). One value per cell.
-- Four rows of the sheet hold two products in one cell, such as
-- 'Black Tea 500g, Potato Chips'. Each product gets its own row here.
CREATE TABLE staging.sales_1nf (
  org_id         text NOT NULL,
  order_id       integer NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  customer_city  text NOT NULL,
  product_name   text NOT NULL,
  category       text NOT NULL,
  price          integer NOT NULL CHECK (price > 0),       -- whole rupees: a real number now
  quantity       integer NOT NULL CHECK (quantity > 0),
  -- One order has many products, so order_id alone can't name a row.
  PRIMARY KEY (org_id, order_id, product_name)
);

-- string_to_array cuts 'a, b' into a list at each ', '. unnest turns the lists
-- into rows, side by side: first product with first price, second with second.
-- A cell with one value gives one row. ::integer turns the text '850' into 850.
INSERT INTO staging.sales_1nf
SELECT f.org_id, f.order_id, f.order_date, f.customer_name, f.customer_email, f.customer_city,
       item.product_name, item.category, item.price::integer, item.quantity::integer
  FROM staging.flat_sales AS f
 CROSS JOIN LATERAL unnest(
         string_to_array(f.product_name, ', '),
         string_to_array(f.category, ', '),
         string_to_array(f.price, ', '),
         string_to_array(f.quantity, ', ')
       ) AS item (product_name, category, price, quantity);
