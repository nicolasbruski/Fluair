-- The physical column deliberately keeps its legacy name during the rollout.
-- Do not reduce it back to CHAR(14) after CPF or alphanumeric CNPJ values are stored.
ALTER TABLE `customers`
  MODIFY COLUMN `cnpj` VARCHAR(14) NULL;
