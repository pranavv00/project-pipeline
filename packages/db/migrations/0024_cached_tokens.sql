-- How much of each agent call's input the provider served from its prompt cache.
ALTER TABLE agent_runs ADD COLUMN cached_input_tokens integer NOT NULL DEFAULT 0
  CHECK (cached_input_tokens BETWEEN 0 AND input_tokens);
