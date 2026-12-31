-- Records which build (c or py) a score came from; NULL = old rows, read as c.
-- UPGRADE ONLY: run this on the existing live D1 (its scores table predates `build`),
-- BEFORE deploying the new Worker, which reads/writes the column. A fresh database built
-- from schema.sql already has the column, so do NOT also run this there (it would fail with
-- "duplicate column name: build").
ALTER TABLE scores ADD COLUMN build TEXT;
