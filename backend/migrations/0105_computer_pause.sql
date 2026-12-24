-- One computer may be paused while the others go on: this is what the button in the app does. NULL: it is not paused.
ALTER TABLE computers ADD COLUMN paused_at timestamptz;
