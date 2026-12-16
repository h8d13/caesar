-- Prediction pools are gone, and so is the migration that created their
-- tables (0023): a new database never has them. This only clears them out of
-- a database that ran 0023 before it was removed.
DROP TABLE IF EXISTS `prediction_bets`;
--> statement-breakpoint
DROP TABLE IF EXISTS `prediction_options`;
--> statement-breakpoint
DROP TABLE IF EXISTS `prediction_pools`;
