ALTER TABLE padlets ADD COLUMN layout_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
