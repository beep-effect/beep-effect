CREATE TABLE driver_migrated_notes (
  id SERIAL PRIMARY KEY,
  body TEXT NOT NULL
);
CREATE UNIQUE INDEX driver_migrated_notes_body_unique_idx ON driver_migrated_notes (body);
