-- Step 08 instruction 8: an index for search by meaning.
--
-- HNSW is a map of neighbours: from one passage you can walk to the ones near it, so
-- Postgres doesn't have to compare the question with every passage. It is approximate:
-- it can miss one. With a few hundred passages Postgres reads them all instead, which
-- is fast and exact, and it decides that by itself. The index costs storage and makes
-- each INSERT slower, from the first passage on.
--
-- vector_cosine_ops matches the <=> in the search. With another operator, the index
-- would never be used.
CREATE INDEX policy_passages_embedding_hnsw
    ON policy_passages USING hnsw (embedding vector_cosine_ops);
