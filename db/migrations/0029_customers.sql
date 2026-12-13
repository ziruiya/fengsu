CREATE TABLE customer_flags (
  corporation_id uuid NOT NULL REFERENCES corporations(id) ON DELETE CASCADE,
  phone text NOT NULL CHECK (phone ~ '^[0-9+]{6,20}$'),
  is_blacklisted boolean NOT NULL DEFAULT false,
  blacklist_reason text,
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (corporation_id, phone)
);

CREATE TABLE customer_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id uuid NOT NULL REFERENCES corporations(id) ON DELETE CASCADE,
  phone text NOT NULL CHECK (phone ~ '^[0-9+]{6,20}$'),
  body text NOT NULL CHECK (btrim(body) <> ''),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_notes_lookup_idx ON customer_notes (corporation_id, phone, created_at DESC, id DESC);
CREATE INDEX bookings_customer_lookup_idx ON bookings (customer_phone, shop_id) WHERE pii_anonymized_at IS NULL;
