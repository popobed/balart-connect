ALTER TABLE session_intents
  ADD COLUMN IF NOT EXISTS source_language_code TEXT REFERENCES languages(code);
