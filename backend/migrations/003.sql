-- User-entered inventory stays separate from live agent measurements.
ALTER TABLE servers ADD COLUMN tag TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN os_label TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN cpu_cores INTEGER;
ALTER TABLE servers ADD COLUMN cpu_model TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN mem_total TEXT NOT NULL DEFAULT '';
ALTER TABLE servers ADD COLUMN disk_total TEXT NOT NULL DEFAULT '';
